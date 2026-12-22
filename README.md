# Impact Matchups

Impact Matchups uses the Fight Card design on desktop and mobile. The homepage opens on a question picker with 19 prompts. Choose a question and how to match people, then watch the entrances and vote.

- **Matched by career** uses sourced evidence for both entrants. The last-shot pool is NBA-only. The 100-meter pool uses verified sprinters.
- **Surprise me** draws from all 214 entrants. Profiles without relevant evidence explain the comparison as a hypothetical.
- **Today’s Main Event** features a question and pairing from the career pools. It changes at midnight Eastern.

A person can qualify for several questions. Open a person’s profile to see a short biography focused on the active question. Sourced profiles have a link to the evidence. The existing entrance clips play where available. Drake uses the existing portrait, and the 22 new entrants have profile cards until clips are available.

## Run locally

Requires Python 3.10 or later. Run the following from the unzipped app folder.

~~~sh
python3 server.py
~~~

Open [Impact Matchups](http://127.0.0.1:8765) in a browser. Use **Next matchup** and the back arrow to stay in the same question and mode. Cast a vote to reveal the split. **Settle this with a friend** opens a share sheet with a link to the exact question and pairing. Share a reachable host address when the recipient is on a different computer.

Votes are stored in `data/votes.sqlite3` and counted once per browser cookie for each question and pair. The same question and pair share totals across both modes. Existing pair-only links and ballots use their original voting records. New topic ballots have separate totals.

To use the original vote database from the Codex workspace, run this command from the workspace root.

~~~sh
python3 work/voting-app/server.py --db work/voting-app-data/votes.sqlite3
~~~

## Maintain the roster

`questions.json` defines the prompt ID and the type of evidence it requires. Keep question IDs stable once people have voted.

`career-profiles.json` holds new entrants, short introductions, and sourced evidence by career topic. Add each applicable area to a person’s evidence. An optional `copy` entry keyed by question ID can supply a bespoke three-sentence profile for that exact question. Profile links are exposed in the app alongside the relevant evidence.

Optional media uses the same entrant ID in `public/media/people/`. A JPG is the posed still and an MP4 is the entrance. Keep entrant IDs stable once people have voted. Update `media-index.json` with the filenames when adding or removing bundled media so hosted functions can identify the assets served by the CDN.

## Hosted deployment

Vercel serves the files in `public/` and runs `app.py` as the Flask API. For Supabase, apply the migration in `supabase/migrations/`, set a password for the `impact_matchups_app` role, and enable login for that role. Store its transaction-mode pooler URL in the sensitive, server-only `SUPABASE_DATABASE_URL` production variable. The role can read and insert votes in the private schema.

For another dedicated Postgres database, set `DATABASE_URL` or `POSTGRES_URL` instead. The API creates its vote table on first use with that configuration.

The hosted database starts with an empty ballot history. Local vote databases and deployment environment files are excluded from version control.
