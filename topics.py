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
    def __init__(self, people, seed, starters=()):
        self.pairs = [pair_key(left, right) for left, right in combinations(sorted(people), 2)]
        random.Random(seed).shuffle(self.pairs)
        if starters:
            eligible = set(self.pairs)
            first = dict.fromkeys(pair for pair in starters if pair in eligible)
            self.pairs = [*first, *(pair for pair in self.pairs if pair not in first)]
        self.positions = {pair: index for index, pair in enumerate(self.pairs)}

    def at(self, params):
        if not self.pairs:
            raise ValueError("No matchups with walk-ins are available")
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
        self.general_bios = load(root / "general-bios.json")
        self.people = {person["id"]: person for person in people + research["additions"]}
        if len(self.people) != len(people) + len(research["additions"]):
            raise ValueError("Duplicate entrant ID in the question roster")
        if not self.profiles.keys() <= self.people.keys():
            raise ValueError("A career profile references a missing entrant")
        if not self.general_bios.keys() <= self.people.keys():
            raise ValueError("A general bio references a missing entrant")

        self.media = root / "public" / "media" / "people"
        media_index = root / "media-index.json"
        self.media_index = set(load(media_index)) if media_index.is_file() else set()
        self.walkin_entrants = {
            person_id for person_id in self.people
            if self.has_media(person_id + ".mp4")
        }
        self.everyone = Schedule(self.walkin_entrants, "impact-matchups")
        self.career = {}
        qualified_by_topic = {}
        for topic, question in self.questions.items():
            qualified = {
                person_id for person_id, profile in self.profiles.items()
                if question["evidence"] in profile["evidence"]
            }
            if len(qualified) < 2:
                raise ValueError("Add career evidence for at least two people under " + topic)
            qualified_by_topic[topic] = qualified
            self.career[topic] = Schedule(qualified & self.walkin_entrants, topic)
        self.daily = []
        for topic, left, right in research["main_events"]:
            if left == right or not {left, right} <= qualified_by_topic[topic]:
                raise ValueError("A main event is missing career evidence")
            if pair_key(left, right) in self.career[topic].positions:
                self.daily.append((topic, left, right))

    def has_media(self, filename):
        return filename in self.media_index or (self.media / filename).is_file()

    def ballot_exists(self, ballot):
        topic, separator, pair = ballot.partition("~")
        return bool(separator and topic in self.questions and pair in self.everyone.positions)

    def public_person(self, person_id):
        person = self.people[person_id]
        profile = self.profiles.get(person_id, {})
        base = "/media/people/" + person_id
        return {
            **person,
            "field": profile.get("field", person["field"]),
            "poster": base + ".jpg" if self.has_media(person_id + ".jpg") else None,
            "clip": base + ".mp4" if person_id in self.walkin_entrants else None,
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

        return {**person, "bio": self.general_bio(person_id, profile),
                "source": None, "career_match": False}

    def general_bio(self, person_id, profile):
        if person_id in self.general_bios:
            return self.general_bios[person_id]
        if profile:
            details = dict.fromkeys(fact["detail"] for fact in profile["evidence"].values())
            return [profile["intro"], *details][:3]
        return None

    def main_event(self, day, start):
        if not self.daily:
            return None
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
            {
                **{key: question[key] for key in ("id", "category", "question")},
                "career_available": bool(self.career[question["id"]].pairs),
            }
            for question in self.questions.values()
            if question.get("listed", True) and self.everyone.pairs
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
