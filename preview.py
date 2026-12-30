"""Preview the standalone HTML on loopback, including the YouTube player."""
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from time import monotonic


HTML = Path(__file__).resolve().parent / 'offline' / 'Vesta-MMC-Backlight-Patcher.html'


class Preview(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Host') != self.server.authority or self.path not in ('/', '/index.html'):
            self.send_error(404)
            return
        content = HTML.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(content)


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Preview) as server:
        server.authority = f'127.0.0.1:{server.server_port}'
        url = f'http://{server.authority}/'
        print(url, flush=True)
        if '--no-browser' not in sys.argv:
            webbrowser.open(url)
        server.timeout = 1
        stop = monotonic() + 2 * 60 * 60
        try:
            while monotonic() < stop:
                server.handle_request()
        except KeyboardInterrupt:
            pass
