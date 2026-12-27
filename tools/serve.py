"""Dev server: serves the repo and accepts POST /shot/<name>.png so renders can
be written to tools/shots/ and looked at.

    python3 tools/serve.py [port]
"""
import http.server, pathlib, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tools' / 'shots'; OUT.mkdir(parents=True, exist_ok=True)

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=str(ROOT), **k)
    def do_POST(self):
        if not self.path.startswith('/shot/'): return self.send_error(404)
        name = pathlib.Path(self.path[6:]).name or 'shot.png'
        (OUT / name).write_bytes(self.rfile.read(int(self.headers['Content-Length'])))
        self.send_response(200); self.send_header('Content-Length', '2')
        self.end_headers(); self.wfile.write(b'ok')
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()
    def log_message(self, *a): pass

http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8783), H).serve_forever()
