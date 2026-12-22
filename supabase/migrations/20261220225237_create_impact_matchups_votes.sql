CREATE SCHEMA impact_matchups;
REVOKE ALL ON SCHEMA impact_matchups FROM PUBLIC;

CREATE TABLE impact_matchups.votes (
    matchup TEXT NOT NULL,
    voter TEXT NOT NULL,
    choice INTEGER NOT NULL CHECK (choice IN (0, 1)),
    PRIMARY KEY (matchup, voter)
);

ALTER TABLE impact_matchups.votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON impact_matchups.votes FROM PUBLIC;

CREATE ROLE impact_matchups_app NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA impact_matchups TO impact_matchups_app;
GRANT SELECT, INSERT ON impact_matchups.votes TO impact_matchups_app;

CREATE POLICY tally_votes ON impact_matchups.votes
    FOR SELECT TO impact_matchups_app USING (true);

CREATE POLICY cast_votes ON impact_matchups.votes
    FOR INSERT TO impact_matchups_app WITH CHECK (true);
