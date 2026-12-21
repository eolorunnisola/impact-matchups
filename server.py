"""Local HTTP and SQLite server for the matchup voting app."""
import argparse
import json
from datetime import date, datetime, timezone
from functools import partial
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fictional import FictionalMatchups
from rotation import MAIN_EVENTS, build_rotation
from topics import TopicMatchups
from poster_matchups import PosterMatchups
from votes import initialize, sqlite_state

ROOT = Path(__file__).resolve().parent
TOPICS = TopicMatchups(ROOT)
FICTIONAL = FictionalMatchups(ROOT, TOPICS.has_media)
TV = PosterMatchups(ROOT / "tv-shows.json", category="TV Shows", mode="tv")
MOVIES = PosterMatchups(ROOT / "movies.json", category="Movies", mode="movie")
ROTATION = [
    matchup for matchup in build_rotation(ROOT / "roster.json")
    if all(person["id"] in TOPICS.walkin_entrants for person in matchup["people"])
]
POSITIONS = {matchup["id"]: index for index, matchup in enumerate(ROTATION)}
DAILY_START = date(2026, 12, 19)
DAILY_PAIRS = [key for key in MAIN_EVENTS if key in POSITIONS]
try:
    DAILY_TIMEZONE = ZoneInfo("America/New_York")
except ZoneInfoNotFoundError:
    DAILY_TIMEZONE = timezone.utc
COOKIE = "lineup_voter"


def main_event(day):
    if not DAILY_PAIRS:
        return ROTATION[0]["id"]
    return DAILY_PAIRS[(day - DAILY_START).days % len(DAILY_PAIRS)]


def voter_id(value):
    try:
        if value and len(value) == 32 and UUID(hex=value).version == 4:
            return value, False
    except ValueError:
        pass
    return uuid4().hex, True


def valid_ballot(matchup):
    return (matchup in POSITIONS or TOPICS.ballot_exists(matchup)
            or FICTIONAL.ballot_exists(matchup) or TV.ballot_exists(matchup)
            or MOVIES.ballot_exists(matchup))


def read_choice(raw):
    if not 1 <= len(raw) <= 512:
        raise ValueError("Unexpected ballot size")
    choice = json.loads(raw)["choice"]
    if type(choice) is not int or choice not in (0, 1):
        raise ValueError("Unexpected ballot choice")
    return choice


def question_catalog():
    today = datetime.now(DAILY_TIMEZONE).date()
    return {"questions": TOPICS.catalog() + FICTIONAL.catalog() + TV.catalog() + MOVIES.catalog(),
            "main_event": TOPICS.main_event(today, DAILY_START)}


def rotation_lineup(params):
    today = datetime.now(DAILY_TIMEZONE).date()
    topic = params.get("topic", [""])[0]
    if topic in TV.questions:
        return TV.lineup(params)
    if topic in MOVIES.questions:
        return MOVIES.lineup(params)
    if topic in FICTIONAL.topics:
        return FICTIONAL.lineup(params)
    if "topic" in params or "mode" in params:
        return TOPICS.lineup(params, TOPICS.main_event(today, DAILY_START))

    if not ROTATION:
        raise ValueError("No matchups with walk-ins are available")
    featured_id = main_event(today)
    if "pair" in params:
        index = POSITIONS[params["pair"][0]]
    elif "index" in params:
        index = int(params["index"][0]) % len(ROTATION)
    else:
        index = POSITIONS[featured_id]
    matchup = ROTATION[index]
    return {
        **matchup, "pair": matchup["id"], "topic": None, "mode": None,
        "question": "Who had the greater impact?", "category": "Legacy matchup",
        "people": [TOPICS.public_person(person["id"]) for person in matchup["people"]],
        "position": index, "total": len(ROTATION),
        "main_event": {"id": featured_id, "date": today.isoformat()},
    }


class VotingHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, database, **kwargs):
        self.database = database
        super().__init__(*args, directory=str(ROOT / "public"), **kwargs)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def translate_path(self, path):
        if urlsplit(path).path.rstrip("/") in {"/questions", "/matchups"}:
            path = "/index.html"
        return super().translate_path(path)

    def voter(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            entry = cookie.get(COOKIE)
        except CookieError:
            entry = None
        return voter_id(entry.value if entry else None)

    def send_json(self, status, data, new_voter=None):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if new_voter:
            self.send_header(
                "Set-Cookie",
                f"{COOKIE}={new_voter}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax",
            )
        self.end_headers()
        self.wfile.write(body)

    def matchup(self):
        path = urlsplit(self.path).path
        prefix = "/api/matchups/"
        return path.removeprefix(prefix) if path.startswith(prefix) else ""

    def state(self, matchup, choice=None, lineup=None):
        voter, fresh = self.voter()
        payload = sqlite_state(self.database, matchup, voter, choice)
        if lineup is not None:
            payload["lineup"] = lineup
        self.send_json(200, payload, voter if fresh else None)

    def rotation(self, query):
        params = parse_qs(query)
        try:
            lineup = rotation_lineup(params)
        except (KeyError, ValueError):
            return self.send_json(404, {"error": "Matchup not found."})
        self.state(lineup["id"], lineup=lineup)

    def do_GET(self):
        uri = urlsplit(self.path)
        if uri.path == "/api/rotation":
            return self.rotation(uri.query)
        if uri.path == "/api/questions":
            return self.send_json(200, question_catalog())
        if not uri.path.startswith("/api/"):
            return super().do_GET()
        matchup = self.matchup()
        if not valid_ballot(matchup):
            return self.send_json(404, {"error": "Matchup not found."})
        self.state(matchup)

    def do_POST(self):
        matchup = self.matchup()
        if not valid_ballot(matchup):
            return self.send_json(404, {"error": "Matchup not found."})
        if self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"error": "Send a JSON ballot."})
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 1 <= length <= 512:
                raise ValueError
            choice = read_choice(self.rfile.read(length))
        except (ValueError, TypeError, KeyError):
            return self.send_json(400, {"error": "Choose one of the two people."})
        self.state(matchup, choice)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "votes.sqlite3")
    args = parser.parse_args()
    initialize(args.db)
    with ThreadingHTTPServer((args.host, args.port), partial(VotingHandler, database=args.db)) as server:
        print(f"Voting app running at http://{args.host}:{args.port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
