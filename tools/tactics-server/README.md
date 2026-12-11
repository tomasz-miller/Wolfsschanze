# Tactics server

An optional local decision server for the game's Tactical AI. It loads an MLX build of bison-1 or groundhog-1 on Apple
Silicon and answers the game's squad questions (`order`, `aggression`). The game plays the same without it.

- Listens on `127.0.0.1` only (no option to change that), port 8765 by default. Requests whose `Host` is not
  `127.0.0.1:<port>` or `localhost:<port>`, or whose `Origin` is not allowed, get 403.
- `GET /health` and `POST /v1/systemone` (`{state, questions}` in, the model card's answer shape out; body at most 64 KiB).
- CORS only for the game's dev origins, `http://localhost:5173` and `http://127.0.0.1:5173` (add more with `--origin`).
- One engine thread loads the model and runs one decision at a time, about 1.5 s each on an M5 Pro. At most 4
  wait; more get 503 `busy`, and a request that waits over 3 s (the game's own timeout) gets 503 `timeout`.

**Trust:** the server runs Python code from the model repo's `engine/` folder. Only use a model repo you trust.

## Install

```bash
cd tools/tactics-server
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Download a model

Models live outside the repo, in `/Users/tomasz/Projekty/LLMs/<org>/<repo>`:

```bash
hf download <org>/<repo> --local-dir /Users/tomasz/Projekty/LLMs/<org>/<repo>
```

`bison-1-MLX-4bit` is 16.1 GiB (17.3 GB), `groundhog-1-MLX-4bit` about 13 GB.

## Run

```bash
WOLFS_TACTICS_MODEL=/Users/tomasz/Projekty/LLMs/<org>/<repo> python3 server.py
# or: python3 server.py --model <path> [--port 8765] [--origin URL ...]
```

Loading takes a while; the server prints `serving ...` when it is ready. Then in the game open Options and switch
Tactical AI on; the status line should read "Local AI connected".

- With the dev server (`http://localhost:5173`) the page and the server are both on loopback, so Chrome should not
  ask about local network access. The prompt matters only for a page served from another address: allow it there.
  If it was blocked, the game shows "Browser blocked local access"; reset the permission in the site settings.
- Safari is not supported.

## Test

From the repo root (stdlib only, a fake engine, no mlx or model needed):

```bash
python3 -m unittest tools/tactics-server/test_server.py
```

`npm test` does not run these.
