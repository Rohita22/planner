"""Run the planner on your laptop:  python3 dev.py  then open http://localhost:3000"""
import json
import os
import ssl
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("PORT", 3000))
# Only these files are ever served, so .env can't be downloaded
FILES = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/styles.css": ("styles.css", "text/css"),
    "/store.js": ("store.js", "text/javascript"),
    "/ai.js": ("ai.js", "text/javascript"),
    "/app.js": ("app.js", "text/javascript"),
}


def env(name, default=""):
    """Read a value from .env each time, so editing the key needs no restart."""
    try:
        with open(os.path.join(ROOT, ".env"), encoding="utf-8") as f:
            for line in f:
                key, sep, value = line.strip().partition("=")
                if sep and key.strip() == name:
                    return value.strip().strip("\"'") or default
    except FileNotFoundError:
        pass
    return os.environ.get(name, default)


def tls():
    context = ssl.create_default_context()
    # Some Mac Python installs ship without certificates; use the system's
    if os.path.exists("/etc/ssl/cert.pem"):
        context.load_verify_locations("/etc/ssl/cert.pem")
    return context


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body, content_type="application/json"):
        if isinstance(body, dict):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def local_request(self):
        return self.headers.get("Host") in (f"localhost:{PORT}", f"127.0.0.1:{PORT}")

    def do_GET(self):
        entry = FILES.get(self.path.split("?")[0])
        if not entry or not self.local_request():
            return self.reply(404, {"error": "Not found"})
        with open(os.path.join(ROOT, entry[0]), "rb") as f:
            self.reply(200, f.read(), entry[1])

    def do_POST(self):
        # Requiring JSON stops other websites from silently calling this
        if (self.path != "/api/chat" or not self.local_request()
                or self.headers.get("Content-Type") != "application/json"):
            return self.reply(404, {"error": "Not found"})
        key = env("GROQ_API_KEY")
        if not key:
            return self.reply(500, {"error": "Add your key to the .env file: GROQ_API_KEY=..."})
        try:
            length = int(self.headers.get("Content-Length", 0))
            messages = json.loads(self.rfile.read(length))["messages"]
        except (ValueError, KeyError, TypeError):
            return self.reply(400, {"error": "Bad request"})

        payload = {
            "model": env("GROQ_MODEL", "qwen/qwen3.8-27b"),
            "messages": messages,
            "temperature": 0.2,
            "max_completion_tokens": 4096,
            "reasoning_effort": "none",
            "response_format": {"type": "json_object"},
        }
        request = urllib.request.Request(
            "https://api.groq.com/openai/v1/chat/completions",
            data=json.dumps(payload).encode(),
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json",
                     "User-Agent": "planner/1.0"},
        )
        try:
            with urllib.request.urlopen(request, timeout=60, context=tls()) as response:
                body = json.load(response)
            self.reply(200, {"content": body["choices"][0]["message"]["content"]})
        except urllib.error.HTTPError as e:
            try:
                detail = json.load(e)["error"]["message"]
            except Exception:
                detail = str(e.code)
            self.reply(502 if e.code == 401 else e.code, {"error": f"Groq: {detail}"})
        except Exception as e:
            self.reply(502, {"error": f"Could not reach Groq: {e}"})


if __name__ == "__main__":
    print(f"Planner running at http://localhost:{PORT}  (Ctrl+C to stop)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
