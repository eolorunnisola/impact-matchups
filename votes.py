"""Persistent vote storage for local and hosted deployments."""
import sqlite3
from contextlib import closing
from functools import cache


SCHEMA = """
    CREATE TABLE IF NOT EXISTS votes (
        matchup TEXT NOT NULL,
        voter TEXT NOT NULL,
        choice INTEGER NOT NULL CHECK (choice IN (0, 1)),
        PRIMARY KEY (matchup, voter)
    )
"""


def initialize(database):
    database.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(database)) as connection, connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute(SCHEMA)


def snapshot(rows):
    counts = [0, 0]
    selected = None
    for option, count, is_mine in rows:
        counts[option] = count
        if is_mine:
            selected = option
    return {"counts": counts, "choice": selected}


def sqlite_state(database, matchup, voter, choice=None):
    with closing(sqlite3.connect(database, timeout=8)) as connection, connection:
        if choice is not None:
            connection.execute("""
                INSERT INTO votes (matchup, voter, choice) VALUES (?, ?, ?)
                ON CONFLICT (matchup, voter) DO NOTHING
            """, (matchup, voter, choice))
        rows = connection.execute("""
            SELECT choice, COUNT(*), MAX(voter = ?)
            FROM votes WHERE matchup = ? GROUP BY choice
        """, (voter, matchup)).fetchall()
    return snapshot(rows)


def connect_postgres(database_url):
    import psycopg

    return psycopg.connect(database_url, connect_timeout=8, prepare_threshold=None)


@cache
def initialize_postgres(database_url):
    # Serialize schema creation across cold starts on different function instances.
    with connect_postgres(database_url) as connection:
        connection.execute("SELECT pg_advisory_xact_lock(846117321)")
        connection.execute(SCHEMA)


def postgres_state(database_url, matchup, voter, choice=None, *, schema=None):
    from psycopg import sql

    if schema is None:
        initialize_postgres(database_url)
    table = sql.Identifier(schema, "votes") if schema else sql.Identifier("votes")
    with connect_postgres(database_url) as connection:
        if choice is not None:
            connection.execute(sql.SQL("""
                INSERT INTO {} (matchup, voter, choice) VALUES (%s, %s, %s)
                ON CONFLICT (matchup, voter) DO NOTHING
            """).format(table), (matchup, voter, choice))
        rows = connection.execute(sql.SQL("""
            SELECT choice, COUNT(*), BOOL_OR(voter = %s)
            FROM {} WHERE matchup = %s GROUP BY choice
        """).format(table), (voter, matchup)).fetchall()
    return snapshot(rows)
