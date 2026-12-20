"""Career-backed subject pools and stable, question-specific matchup IDs."""

import json
import random
from itertools import combinations


MODES = ("career", "random")


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def pair_key(left, right):
    return "--".join(sorted((left, right)))


class Schedule:
    def __init__(self, people, seed):
        self.pairs = [pair_key(left, right) for left, right in combinations(sorted(people), 2)]
        random.Random(seed).shuffle(self.pairs)
        self.positions = {pair: index for index, pair in enumerate(self.pairs)}

    def at(self, params):
        if "pair" in params:
            index = self.positions[params["pair"][0]]
        elif "index" in params:
            index = int(params["index"][0]) % len(self.pairs)
        else:
            index = random.randrange(len(self.pairs))
        return self.pairs[index], index


class TopicMatchups:
    def __init__(self, root):
        self.questions = {item["id"]: item for item in load(root / "questions.json")}
        people = load(root / "roster.json")
        research = load(root / "career-profiles.json")
        self.profiles = research["profiles"]
        self.people = {person["id"]: person for person in people + research["additions"]}
        if len(self.people) != len(people) + len(research["additions"]):
            raise ValueError("Duplicate entrant ID in the question roster")
        if not self.profiles.keys() <= self.people.keys():
            raise ValueError("A career profile references a missing entrant")

        self.media = root / "public" / "media" / "people"
        media_index = root / "media-index.json"
        self.media_index = set(load(media_index)) if media_index.is_file() else set()
        self.everyone = Schedule(self.people, "impact-matchups")
        self.career = {}
        for topic, question in self.questions.items():
            qualified = [
                person_id for person_id, profile in self.profiles.items()
                if question["evidence"] in profile["evidence"]
            ]
            if len(qualified) < 2:
                raise ValueError("Add career evidence for at least two people under " + topic)
            self.career[topic] = Schedule(qualified, topic)
        self.daily = research["main_events"]
        for topic, left, right in self.daily:
            if pair_key(left, right) not in self.career[topic].positions:
                raise ValueError("A main event is missing career evidence")

    def ballot_exists(self, ballot):
        topic, separator, pair = ballot.partition("~")
        return bool(separator and topic in self.questions and pair in self.everyone.positions)

    def public_person(self, person_id):
        person = self.people[person_id]
        profile = self.profiles.get(person_id, {})
        base = "/media/people/" + person_id
        still = person_id + ".jpg"
        clip = person_id + ".mp4"
        return {
            **person,
            "field": profile.get("field", person["field"]),
            "poster": base + ".jpg" if still in self.media_index or (self.media / still).is_file() else None,
            "clip": base + ".mp4" if clip in self.media_index or (self.media / clip).is_file() else None,
            "pronoun": profile.get("pronoun"),
        }

    def profile_for(self, person_id, question):
        person = self.public_person(person_id)
        profile = self.profiles.get(person_id)
        fact = profile["evidence"].get(question["evidence"]) if profile else None
        if fact:
            exact = profile.get("copy", {}).get(question["id"])
            bio = exact or [profile["intro"], fact["detail"], question["angle"]]
            return {**person, "bio": bio, "source": fact["source"], "career_match": True}

        intro = profile["intro"] if profile else self.roster_intro(person)
        bio = [
            intro,
            question["hypothetical"],
            "This profile has no career evidence for that comparison, so it’s a what-if.",
        ]
        return {**person, "bio": bio, "source": None, "career_match": False}

    @staticmethod
    def roster_intro(person):
        field = person["field"]
        if "," in field or "&" in field or "Stars" in field:
            return f"{person['name']} appears in the roster’s {field.lower()} group."
        return f"{person['name']} comes to this matchup from the world of {field.lower()}."

    def main_event(self, day, start):
        topic, left, right = self.daily[(day - start).days % len(self.daily)]
        pair = pair_key(left, right)
        return {
            "topic": topic,
            "pair": pair,
            "id": topic + "~" + pair,
            "date": day.isoformat(),
            "question": self.questions[topic]["question"],
            "people": [self.people[left]["name"], self.people[right]["name"]],
        }

    def catalog(self):
        return [
            {key: question[key] for key in ("id", "category", "question")}
            for question in self.questions.values()
        ]

    def lineup(self, params, featured):
        topic = params["topic"][0]
        mode = params.get("mode", ["career"])[0]
        if mode not in MODES:
            raise ValueError("Unknown matchup mode")
        question = self.questions[topic]
        schedule = self.career[topic] if mode == "career" else self.everyone
        pair, position = schedule.at(params)
        # Ballot positions follow the ID order, even if a clip's entrance side changes.
        left, right = pair.split("--", 1)
        return {
            "id": topic + "~" + pair,
            "pair": pair,
            "topic": topic,
            "mode": mode,
            "category": question["category"],
            "question": question["question"],
            "position": position,
            "total": len(schedule.pairs),
            "people": [self.profile_for(left, question), self.profile_for(right, question)],
            "main_event": featured,
        }
