"""Serve an exported web build with SPA fallback (unknown paths get index.html).

  python scripts/serve_spa.py apps/app/dist 8080

Only for local runs and CI end-to-end tests; production uses Cloudflare Workers static assets.
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else 'apps/app/dist').resolve()
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8080


class Server(ThreadingHTTPServer):
    # The default of 5 waiting connections refuses some of a page's files at random.
    request_queue_size = 128


class SpaHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        path = Path(self.translate_path(self.path))
        if not path.exists() and '.' not in Path(self.path.split('?')[0]).name:
            self.path = '/index.html'
        return super().send_head()

    def log_message(self, format, *args):
        pass


if __name__ == '__main__':
    server = Server(('127.0.0.1', PORT), partial(SpaHandler, directory=str(ROOT)))
    print(f'serving {ROOT} on http://127.0.0.1:{PORT}', flush=True)
    server.serve_forever()
