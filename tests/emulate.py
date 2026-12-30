"""Exercise the VMBP presets and a custom scale from the HTML. Unicorn 2.1.4."""
import hashlib
import struct
from verify import require, decode


def check_image(name, source, raw):
    from unicorn import (Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_CODE,
                         UC_PROT_EXEC, UC_PROT_READ, UC_PROT_WRITE, UC_HOOK_MEM_WRITE)
    from unicorn.arm_const import (UC_ARM_REG_R0 as R0, UC_ARM_REG_R1 as R1,
                                   UC_ARM_REG_R2 as R2, UC_ARM_REG_R4 as R4,
                                   UC_ARM_REG_PC as PC, UC_ARM_REG_SP as SP, UC_ARM_REG_LR as LR)


    experiment = name != "vmbp_stable"
    nonzero = name == "vmbp_belowone_nonzero"
    keep_zero = name == "vmbp_belowone" or nonzero
    image = decode(raw)
    print("Checking", name, hashlib.sha256(raw).hexdigest(), flush=True)
    manual = [6 if experiment else 8, 16, 32, 56, 88, 128, 184, 264, 384, 552, 800]
    if nonzero:
        # The edited table puts 0.75% on step 2, also used in automatic mode.
        manual[:3] = [16, 32, 6]
    automatic = [manual[8], manual[2]]
    def restored_index(index):
        if keep_zero and index == 0:
            return 0
        return 6 if experiment and not 1 <= index <= 10 else index
    buf, state, sp, end = 0x1FFFC724, 0x1FFFC144, 0x20007E00, 0x50000
    active, saved, settings = 0x1FFF8221, 0x1FFF822B, 0x1FFF8230
    regs = 0x40024000
    uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
    uc.mem_map(0, 0x51000)
    uc.mem_write(0, image)
    uc.mem_protect(0, 0x51000, UC_PROT_READ | UC_PROT_EXEC)
    for addr, size in ((0x1FFF8000, 0x10000), (0x40020000, 0x2000),
                       (regs, 0x1000), (0x42484000, 0x2000)):
        uc.mem_map(addr, size, UC_PROT_READ | UC_PROT_WRITE)

    sensor = 0
    def execute(start, *args, stop=end):
        uc.mem_write(0x1FFF8108, struct.pack("<H", sensor))
        uc.reg_write(SP, sp)
        uc.reg_write(LR, end | 1)
        for reg, arg in zip((R0, R1, R2), args):
            uc.reg_write(reg, arg)
        try:
            uc.emu_start(start | 1, stop, count=5000)
        except Exception as e:
            raise RuntimeError(f"Entry {start:x}, PC {uc.reg_read(PC):x}") from e
        require(uc.reg_read(PC) == stop, f"Unexpected stop from {start:x}")
        if stop == end:
            require(uc.reg_read(SP) == sp, f"Stack imbalance at {start:x}")
        return uc.reg_read(R0)

    def load_record(row):
        binary = b"S" + bytes([int(row[1:2])]) + bytes.fromhex(row[2:].decode("ascii"))
        uc.mem_write(buf, binary)
        return binary

    rows = raw.splitlines()
    execute(0x247C)
    header = load_record(rows[0])
    require(execute(0x24BC) == 1 and execute(0x253C) == 1, "S0 validation")
    uc.reg_write(R4, state)
    execute(0x2706, stop=0x2734)
    for i, row in enumerate(rows[1:-1], 2):
        load_record(row)
        addr = execute(0x2624, stop=0x2662)  # Stop before programming or sending an ACK.
        require(addr == int(row[4:12], 16), f"S3 address at line {i}")
    values = struct.unpack("<IIII", uc.mem_read(state + 16, 16))
    total = sum(sum(bytes.fromhex(r[4:-2].decode())) for r in rows[1:-1])
    require(values == (len(image), total) * 2, f"MCU accumulator {values}")
    load_record(rows[-1])
    uc.reg_write(R4, state)
    require(execute(0x26F6, stop=0x22D0) == 9, "Final check")
    uc.mem_write(state + 20, struct.pack("<I", total ^ 1))
    require(execute(0x26F6, stop=0x22D0) == 12, "Invalid aggregate accepted")
    uc.mem_write(buf, header)
    uc.mem_write(buf + 22, bytes([header[22] ^ 1]))
    require(execute(0x253C) == 0, "Invalid XOR accepted")
    dirty = 0
    for old, new in zip(source.splitlines()[1:-1], rows[1:-1]):
        if old != new:
            s3 = load_record(new)
            uc.mem_write(buf + 7, bytes([s3[7] ^ 1]))
            require(execute(0x24BC) == 0, "Bad S3 accepted")
            dirty += 1
    print("S0, XOR, 10227 S3, totals and final status OK", len(image), hex(total),
          "negative controls", dirty + 2)

    # The only hooks substituting function bodies are hardware / scheduler / NVM
    # boundaries. The boot validator, selector, fade logic and PWM code run as Thumb.
    nvm = b""
    stored = []
    notices = []
    sensor = fault = busy = 0
    def environment(cpu, addr, size, unused):
        a, b, c = (cpu.reg_read(reg) for reg in (R0, R1, R2))
        if addr == 0x2821A:
            require((a, b) in ((0x24, 0), (7, 0)), "Unexpected settings read")
            cpu.mem_write(c, nvm if a == 0x24 else bytes([50]))
        elif addr == 0x28198:
            require((a, b, c) == (0x24, 0, settings), "Unexpected settings write")
            stored.append(bytes(cpu.mem_read(c, 4)))
        elif addr == 0xDD6A:
            notices.append(a)
        elif addr == 0xA6A0:
            cpu.reg_write(R0, fault)
        elif addr == 0xAFA4:
            cpu.reg_write(R0, busy)
        else:
            require(a == 0x40, "Unexpected timer")
        cpu.reg_write(PC, cpu.reg_read(LR))

    for entry in (0x2821A, 0x28198, 0xDD6A, 0xA6A0, 0xAFA4, 0xAE44, 0xAE78):
        uc.hook_add(UC_HOOK_CODE, environment, begin=entry, end=entry)

    def byte(at):
        return uc.mem_read(at, 1)[0]

    def pwm():
        return struct.unpack("<H2xH", uc.mem_read(regs + 0x210, 6))

    def check(count, context):
        require(pwm() == (count, 800-count), f"{context}: {pwm()} expected {count}")
        require(struct.unpack("<I", uc.mem_read(0x1FFFA5B8, 4))[0] == 800, "Period changed")

    def ticks(code):
        return 6 if experiment and code == 1 else 8*code

    def settle(count, context):
        if byte(active+3):
            check(400, "Initial ramp")
            step = 50
            for _ in range(6):
                execute(0x15BE4)
                step -= 10
                expected = max(count, step*8)
                check(expected, f"Ramp {context}")
                if not byte(active+3):
                    break
            require(not byte(active+3), f"Unfinished ramp {context}")
        check(count, context)

    def cold(mode, day, night, slot):
        nonlocal nvm, sensor, fault, busy
        uc.mem_write(active, bytes(24))
        uc.mem_write(regs, bytes(0x300))
        nvm = bytes([mode, day, night, slot])
        sensor = 0x300 if slot == 1 else 0
        fault = busy = 0
        stored.clear()
        notices.clear()
        execute(0x15838)
        d, n = day, night
        if experiment:
            d, n = restored_index(day), restored_index(night)
            if mode > 1 or slot > 1:
                slot, mode = 0, 0
        elif mode > 1 or slot > 1 or max(day,night) > 10:
            d, n, slot, mode = 7, 1, 0, 0
        actual = bytes(uc.mem_read(settings, 4))
        require(actual == bytes([mode, d, n, slot]), f"Boot fallback {nvm} -> {actual}")
        count = automatic[slot] if mode else manual[(d, n)[slot]]
        # Experimental boot uses the validated manual slot before the first tick.
        initial = manual[(d, n)[slot]] if experiment else manual[0]
        check(initial, f"Boot {nvm}")
        require(ticks(byte(active+4)) == initial, "Boot target")
        require(not stored, "Unexpected immediate NVM write")
        execute(0x15B00)
        execute(0x1598C)
        settle(count, f"Power-on {nvm}")
        require(byte(saved+4) == 1 and (byte(regs+0x100) & 12) == 12, "Display enable")
        require(notices == ([0x108] if mode else []), f"Wrong notification {notices}")
        require(stored == ([actual] if any(actual) else []), f"Settings write {stored!r}")

    for mode in (0, 1):
        for slot in (0, 1):
            for day in range(11):
                for night in range(11):
                    cold(mode, day, night, slot)
    for x in range(11, 256):
        cold(0, x, 10, 0)
        cold(0, 10, x, 1)
    for x in range(2, 256):
        cold(x, 0, 1, 0)
        cold(1, 0, 1, x)
    print("Cold boot + first power-on: 484 valid settings tuples, 998 malformed OK")

    # For every manual pair, exercise the full application tick with an idle
    # timer (direct adjustment) and with an active timer (ramp). Check refresh
    # using the firmware counter that dispatches the second PWM init path.
    def refresh(count):
        nonlocal fault
        uc.mem_write(active+7, bytes([49, 6]))
        fault = 0x45E
        uc.mem_write(regs+0x210, b"\xff"*6)
        execute(0x1598C)
        check(count, "Timer re-init")
        require(byte(active+8) == 7, "Refresh branch missed")
        fault = 0

    def choose(level):
        execute(0x15B2A, level)
        execute(0x1598C)
        settle(manual[level], f"Selected {level}")

    for slot in (0, 1):
        for start in range(11):
            for level in range(11):
                for busy_flag in (0, 1):
                    cold(0, 10, 10, slot)
                    choose(start)
                    busy = busy_flag
                    choose(level)
                    require(byte(saved+1+slot) == level == byte(settings+1+slot), "Manual profile")
                    require(byte(saved+2-slot) == 10, "Other profile altered")
                    refresh(manual[level])
                    execute(0x15AF6)
                    execute(0x1598C)
                    require(byte(saved+4) == 0 and not byte(regs+0x100) & 12, "Display disable")
                    execute(0x15B00)
                    execute(0x1598C)
                    restored = manual[restored_index(level)]
                    settle(restored, f"Wake {slot}/{level}")
                    require(byte(saved+1+slot) == byte(settings+1+slot) == restored_index(level),
                            "Restored index mismatch")
                    refresh(restored)
    print("Manual: both profiles, 484 transitions incl. ramps, refresh, screen off/on OK")

    # Normal and diagnostic profiles share the tests. Keep the exceptional
    # reinitialization separate, as in the original 4120 logic.
    # Run both sensor directions over the real threshold (0x250).
    for slot in (0, 1):
        for level in range(11):
            cold(0, 10, 10, slot)
            choose(level)
            execute(0x15B78)
            execute(0x1598C)
            settle(automatic[slot], "Manual -> automatic")
            for sensor in (0x24F, 0x250, 0x24F):
                target_slot = int(sensor >= 0x250)
                execute(0x1598C)
                execute(0x1598C)
                settle(automatic[target_slot], "Automatic threshold")
            for selected in (1, 0):
                execute((0x15B4E, 0x15B62)[selected])
                execute(0x1598C)
                settle(manual[level if selected == slot else 10], "Return to manual")
    print("Automatic counts",automatic,"both input directions and return to manual OK")
    # A display-open message found in one RVCActive branch. Feed the parsed
    # MCU message, not a simulated vehicle or an assumption of reverse gear.
    def tft(enable):
        uc.mem_write(buf, struct.pack("<HHII",0,0x4403,0,buf+32))
        uc.mem_write(buf+32,bytes([enable]))
        execute(0xAD00, buf)
        execute(0x1598C)
        require(byte(saved+4)==enable, "TFT state mismatch")

    # A separate event sequence, dispatched at emulated queue boundaries.
    # This proves the brightness selector behavior if that event occurs;
    # it does not prove that the real vehicle sends it on reverse.
    def command(code, event, action, selector):
        uc.mem_write(buf,bytes([code,1,1]))
        execute(0x17A30,buf)
        require(notices[-1]==event, "Control event mismatch")
        def word(p):
            return struct.unpack_from("<H",image,p)[0]
        rules=0x31B38
        pos=rules+0xD828+2*event
        require(word(pos+2)==word(pos)+1, "Rule count")
        rule=rules+0x3B6+2*word(rules+0xC5D8+2*word(pos))
        require(word(rule)==0x3003 and word(rule+16)==action, "Action mapping")
        handler=struct.unpack_from("<I",image,0x40820+4*action)[0] & ~1
        require(execute(handler,stop=0xA8B8)==6 and uc.reg_read(R1)==selector, "Action args")
        uc.mem_write(buf,bytes([6,selector]))
        execute(0xAB80,buf)

    if experiment:
        # Exercise real profile setters and capture the NVM writes instead of
        # starting with already sanitized settings. Test both profiles together.
        cases = 0
        for slot in (0,1):
            for other in range(11):
                for auto in (False, True):
                    for turn_off, turn_on in ((0x15AF6,0x15B00), (0x15B0A,0x15B0A), (0,0)):
                        cold(0,10,10,1-slot)
                        choose(other)
                        execute((0x15B4E,0x15B62)[slot])
                        execute(0x1598C)
                        settle(800, "Select profile")
                        choose(0)
                        require(stored[-1][1+slot] == 0, "Test level was not selected")
                        if auto:
                            sensor=0x250 if slot else 0
                            execute(0x15B78)
                            execute(0x1598C)
                            settle(automatic[slot], "Automatic with stored zero")
                            refresh(automatic[slot])
                        expected = bytearray([int(auto),restored_index(0),restored_index(0),slot])
                        expected[2-slot] = restored_index(other)
                        saved_zero = stored[-1]
                        stored.clear()
                        for flag, entry in enumerate((turn_off, turn_on)):
                            if entry:
                                execute(entry)
                                execute(0x1598C)
                            else:
                                tft(flag)
                            require(byte(saved+4)==flag, "Unexpected TFT state")
                        target = automatic[slot] if auto else manual[restored_index(0)]
                        settle(target,"Recovery")
                        refresh(target)
                        for _ in range(8):
                            execute(0x1598C)
                            check(target,"Recovery not stable")
                        require(uc.mem_read(settings,4)==expected and
                                uc.mem_read(saved,4)==expected and stored==([] if keep_zero else [bytes(expected)]),
                                f"Recovery write {stored!r}, expected {expected!r}")
                        recovered=saved_zero if keep_zero else stored[-1]
                        for snapshot in (saved_zero, recovered):
                            cold(*snapshot)
                            check(target,"Reload settings")
                            require(uc.mem_read(settings,4)==expected, "Reload indexes")
                        if not auto:
                            choose(0)
                            check(manual[0], "Deliberate retest")
                        cases+=1
        print("Zero persists:" if keep_zero else "Zero recovery:", cases, "off/on, toggle, TFT, reload OK")
        for slot in (0,1):
            for steps in range(5):
                cold(0,10,10,slot)
                busy=1
                execute(0x15B2A,0)
                execute(0x1598C)
                for _ in range(steps):
                    execute(0x15BE4)
                tft(0)
                tft(1)
                settle(manual[restored_index(0)], "Power cycle during ramp")
                require(byte(settings+1+slot)==restored_index(0), "Interrupted recovery")
        print("Off during dimming: 10 cases OK")

    for slot in (0,1):
        for sensor_value in (0x24F,0x250):
            for level in range(11):
                cold(0,level,level,slot)
                sensor=sensor_value
                tft(0)
                tft(1)
                level=restored_index(level)
                settle(manual[level], "TFT wake, manual")
                require(byte(settings)==0, "Display wake switched to automatic")
                for _ in range(5):
                    execute(0x1598C)
                    check(manual[level],"Wake should remain manual")
                command(0x66,0x117,0x13B,0)
                execute(0x1598C)
                settle(automatic[slot],"First automatic target")
                execute(0x1598C)
                settle(automatic[int(sensor>=0x250)],"Input-dependent target")
                require(uc.mem_read(settings+1,2)==bytes([level,level]),"Changed slider settings")
                command(0x67,0x11C,0x141,1)
                execute(0x1598C)
                settle(manual[level],"Return to previous level")
    print("0x4403 alone: retained manual. Separate 0x117/0x11C via mocked event delivery:",
          automatic, "then back to manual. 44 cases OK")


    # Forced timer re-init reads the saved manual level in stock 4120,
    # even with automatic mode selected. This is separate from sensor changes.
    for slot in (0, 1):
        for level in range(11):
            cold(1, level if slot == 0 else 10, level if slot == 1 else 10, slot)
            refresh(automatic[slot] if experiment else manual[level])
    print("Forced timer re-init in automatic mode: 22 saved profile levels OK")

    cold(0, 10, 10, 0)
    for n in range(11, 256):
        execute(0x15B2A, n)
        require(byte(settings+1) == 10, "Accepted out-of-range menu index")
    for n in range(101):
        execute(0x96A6, 2, 800, n)
        check(ticks(n), "PWM2 init sweep")
        uc.mem_write(regs+0x210, b"\xff"*6)
        execute(0x9822, 2, n)
        check(ticks(n), "PWM2 update sweep")
    for n in range(101, 256):
        execute(0x9822, 2, n)
        check(800, "Out-of-range PWM2 update")
    print("PWM2 codes 0..100, out-of-range guards and all slider values OK")

    # Ensure other PWM channels produce exactly the same peripheral writes
    # (including order, widths and values) as the original firmware.
    def trace(data):
        ref = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        ref.mem_map(0, 0x51000)
        ref.mem_write(0, data)
        ref.mem_protect(0, 0x51000, UC_PROT_READ | UC_PROT_EXEC)
        for addr, size in ((0x1FFF8000, 0x10000), (0x40020000, 0x2000),
                           (regs, 0x1000), (0x42484000, 0x2000)):
            ref.mem_map(addr, size, UC_PROT_READ | UC_PROT_WRITE)
        writes = []
        def watch(cpu, access, addr, size, val, userdata):
            writes.append((addr, size, val))
        ref.hook_add(UC_HOOK_MEM_WRITE, watch, begin=0x40000000, end=0x42485FFF)
        for channel in (0, 4, 8, 10, 12):
            period = 40000 if channel == 10 else 800
            for n in range(101):
                for entry in (0x96A6, 0x9822):
                    ref.reg_write(SP, sp)
                    ref.reg_write(LR, end | 1)
                    ref.reg_write(R0, channel)
                    ref.reg_write(R1, n if entry == 0x9822 else period)
                    ref.reg_write(R2, n)
                    ref.emu_start(entry | 1, end, count=2000)
                    require(ref.reg_read(PC) == end and ref.reg_read(SP) == sp, "PWM test stop")
        return writes
    baseline = trace(decode(source))
    require(baseline and baseline == trace(image), "Other PWM outputs differ")
    print("Channels 0,4,8,10,12:", len(baseline), "register writes match stock")
    print("Manual (ticks, complement)", [(n, 800-n) for n in manual])

    # A new command arriving during an existing transition must win.
    for slot in (0, 1):
        for finish in range(11):
            cold(0, 10, 10, slot)
            busy = 1
            execute(0x15B2A, 0)
            execute(0x1598C)
            execute(0x15BE4)
            check(320, "Interrupted dimming")
            execute(0x15B2A, finish)
            execute(0x1598C)
            # Selecting the same level doesn't restart the existing ramp.
            if finish == 0:
                for _ in range(5):
                    execute(0x15BE4)
                    if not byte(active+3):
                        break
                require(not byte(active+3), "Interrupted ramp did not finish")
            settle(manual[finish], "New level during ramp")
            if finish == 0:
                execute(0x15AF6)
                execute(0x1598C)
                execute(0x15B00)
                execute(0x1598C)
                settle(manual[restored_index(finish)], "Resume after dimming")
                choose(7)
                choose(finish)
                check(manual[finish], "Manual re-selection after resume")
    print("Mid-ramp inputs and manual re-selection after wake OK")
