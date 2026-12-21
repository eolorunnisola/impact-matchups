"""Versioned fictional rounds with stable share links and ballot identities."""

import random

from topics import Schedule, load


MODE = "fictional"
CATEGORY = "Fictional Characters"
# The v1 catalog and seeds define the meaning of already-cast ballots.
VARIANTS = tuple(f"v1-{number}" for number in range(1, 7))


class FictionalMatchups:
    def __init__(self, root, has_media):
        data = load(root / "fictional-rounds-v1.json")
        self.topics = data["topics"]
        self.powers = data["powers"]
        self.people = {}
        for character in data["characters"]:
            base = character["id"]
            if has_media(base + ".mp4"):
                self.people[base] = {
                    **character,
                    "clip": f"/media/people/{base}.mp4",
                    "poster": f"/media/people/{base}.jpg" if has_media(base + ".jpg") else None,
                }
        self.schedule = Schedule(self.people, "fictional-rounds-v1")
        self.total = len(self.schedule.pairs) * len(VARIANTS)

    def catalog(self):
        if not self.total:
            return []
        return [
            {"id": topic, "category": CATEGORY, "name": entry["name"],
             "question": entry["question"], "mode": MODE}
            for topic, entry in self.topics.items()
        ]

    def ballot_exists(self, ballot):
        keys = ballot.split("~")
        if len(keys) != 3:
            return False
        topic, pair, variant = keys
        return topic in self.topics and pair in self.schedule.positions and variant in VARIANTS

    def lineup(self, params):
        topic = params["topic"][0]
        entry = self.topics[topic]
        if not self.total or params.get("mode", [MODE])[0] != MODE:
            raise ValueError("Fictional round unavailable")
        pair_count = len(self.schedule.pairs)
        if "pair" in params:
            pair = params["pair"][0]
            variant = params["round"][0]
            pair_index = self.schedule.positions[pair]
            cycle = (VARIANTS.index(variant) - pair_index) % len(VARIANTS)
            position = cycle * pair_count + pair_index
        else:
            if "round" in params:
                raise ValueError("A round needs a pair")
            position = (int(params["index"][0]) % self.total
                        if "index" in params else random.randrange(self.total))
            # Rotate the scenario as well as the pair on successive matchups.
            cycle, pair_index = divmod(position, pair_count)
            pair = self.schedule.pairs[pair_index]
            variant = VARIANTS[(cycle + pair_index) % len(VARIANTS)]

        ballot = "~".join((topic, pair, variant))
        scenario_index = VARIANTS.index(variant) % len(entry["scenarios"])
        title, stakes, eligible_powers = entry["scenarios"][scenario_index]
        rng = random.Random(ballot)
        people = [
            self.profile_for(person, power, rng)
            for person, power in zip(pair.split("--"), rng.sample(eligible_powers, 2))
        ]
        return {
            "id": ballot,
            "pair": pair,
            "round": variant,
            "topic": topic,
            "mode": MODE,
            "category": CATEGORY,
            "round_type": entry["name"],
            "scenario": {"title": title, "stakes": stakes},
            "question": entry["question"],
            "position": position,
            "total": self.total,
            "people": people,
        }

    def profile_for(self, person_id, power_id, rng):
        character = self.people[person_id]
        field, backstory = rng.choice(character["backstories"])
        power = self.powers[power_id]
        weakness = rng.choice(power["weaknesses"])
        return {
            **{key: character[key] for key in ("id", "name", "pronoun", "side", "clip", "poster")},
            "field": field,
            "bio": [backstory, power["effect"], weakness],
            "power": {"name": power["name"], "effect": power["effect"], "weakness": weakness},
        }
