"""Test the tracked release in an isolated directory, including its offline build."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from threading import Thread

APP = "ne-krapiva"
ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    with tempfile.TemporaryDirectory(prefix=APP + "-check-") as tmp:
        site = Path(tmp) / "site"
        project = site / APP
        # Only files included in Git will reach GitHub Pages. Tests may write to their copy.
        files = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
        for name in files.decode().split("\0"):
            if name:
                target = project / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(ROOT / name, target)

        env = dict(os.environ, TMPDIR=tmp, APP_NAME=APP, PYTHONDONTWRITEBYTECODE="1")
        env["PATH"] = str(Path(sys.executable).parent) + os.pathsep + env["PATH"]

        def run(*command):
            print("Running", *command, flush=True)
            result = subprocess.run(command, cwd=project, env=env, timeout=240,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            print(result.stdout, flush=True)
            if result.returncode:
                if os.environ.get("GITHUB_ACTIONS") == "true":
                    message = result.stdout[-4500:].replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
                    print(f"::error title={command[-1]}::{message}")
                sys.exit(result.returncode)

        run(sys.executable, "tools/build.py")
        for name in ("sw.js", "src/config.js", "assets/app-qr.png", "version.json", ".nojekyll"):
            if (project / name).read_bytes() != (ROOT / name).read_bytes():
                sys.exit(f"Stale {name}. Run python tools/build.py and commit the output.")

        scripts = sorted((project / "tests").glob("*.py"))
        unit = sorted((project / "tests").glob("*.test.*js"))
        if not scripts or not unit:
            sys.exit("Missing browser or Node tests")
        run("node", "--test", *(str(file.relative_to(project)) for file in unit))
        handler = partial(QuietHandler, directory=str(site))
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            env["APP_URL"] = f"http://127.0.0.1:{server.server_port}/{APP}/"
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                for test in scripts:
                    run(sys.executable, str(test.relative_to(project)))
            finally:
                server.shutdown()
        print(f"Passed all {len(scripts)} browser scripts for {APP}")


if __name__ == "__main__":
    main()
