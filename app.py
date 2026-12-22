"""Vercel WSGI entrypoint for Impact Matchups."""
import os

import psycopg
from flask import Flask, jsonify, request, send_from_directory

from server import COOKIE, ROOT, question_catalog, read_choice, rotation_lineup, valid_ballot, voter_id
from votes import initialize, postgres_state, sqlite_state


app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 512
PUBLIC = ROOT / "public"
ON_VERCEL = os.environ.get("VERCEL") == "1"
LOCAL_VOTES = ROOT / "data" / "votes.sqlite3"


@app.after_request
def set_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


def state(matchup, choice=None, lineup=None):
    voter, fresh = voter_id(request.cookies.get(COOKIE))
    supabase_url = os.environ.get("SUPABASE_DATABASE_URL")
    database_url = supabase_url or os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL")
    if ON_VERCEL and not database_url:
        return storage_unavailable(choice, lineup)

    if database_url:
        try:
            schema = "impact_matchups" if supabase_url else None
            payload = postgres_state(database_url, matchup, voter, choice, schema=schema)
        except psycopg.Error as error:
            app.logger.error("Vote storage error: %s", type(error).__name__)
            return storage_unavailable(choice, lineup)
    else:
        initialize(LOCAL_VOTES)
        payload = sqlite_state(LOCAL_VOTES, matchup, voter, choice)
    if lineup is not None:
        payload["lineup"] = lineup
    response = jsonify(payload)
    if fresh:
        response.set_cookie(COOKIE, voter, max_age=31536000, httponly=True,
                            secure=ON_VERCEL or request.is_secure, samesite="Lax")
    return response


def storage_unavailable(choice, lineup):
    if choice is not None:
        return {"error": "Vote storage is temporarily unavailable."}, 503
    payload = {"counts": None, "choice": None, "voting_available": False}
    if lineup is not None:
        payload["lineup"] = lineup
    return payload


@app.get("/api/questions")
def questions():
    return question_catalog()


@app.get("/api/rotation")
def rotation():
    try:
        lineup = rotation_lineup(request.args.to_dict(flat=False))
    except (KeyError, ValueError):
        return {"error": "Matchup not found."}, 404
    return state(lineup["id"], lineup=lineup)


@app.route("/api/matchups/<matchup>", methods=["GET", "POST"])
def ballot(matchup):
    if not valid_ballot(matchup):
        return {"error": "Matchup not found."}, 404
    if request.method != "POST":
        return state(matchup)
    if request.mimetype != "application/json":
        return {"error": "Send a JSON ballot."}, 415
    try:
        choice = read_choice(request.get_data())
    except (KeyError, TypeError, ValueError):
        return {"error": "Choose one of the two people."}, 400
    return state(matchup, choice)


@app.errorhandler(413)
def ballot_too_large(_error):
    return {"error": "Ballot is too large."}, 413


@app.get("/")
def home():
    return send_from_directory(PUBLIC, "index.html")
