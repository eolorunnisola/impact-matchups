"""Poster-based TV matchups with one ballot per question and pair."""

from topics import Schedule, load, pair_key

CATEGORY = "TV Shows"
MODE = "tv"


class TVMatchups:
    def __init__(self, root):
        data = load(root / "tv-shows.json")
        self.shows = {show["id"]: show for show in data["shows"] if show.get("poster")}
        self.subcategories = {group["id"]: group for group in data["subcategories"]}
        self.questions = {}
        self.schedules = {}
        for question in data["questions"]:
            topic = question["id"]
            schedule = Schedule(self.shows.keys() & set(question["eligible"]), topic)
            if schedule.pairs:
                self.questions[topic] = question
                self.schedules[topic] = schedule

    def catalog(self):
        return [
            {"id": topic, "category": CATEGORY, "question": question["question"],
             "mode": MODE, "subcategory": self.subcategories[question["subcategory"]]}
            for topic, question in self.questions.items()
        ]

    def ballot_exists(self, ballot):
        topic, _, pair = ballot.partition("~")
        return topic in self.schedules and pair in self.schedules[topic].positions

    def lineup(self, params):
        topic = params["topic"][0]
        question = self.questions[topic]
        if params.get("mode", [MODE])[0] != MODE:
            raise ValueError("Unknown TV matchup mode")
        schedule = self.schedules[topic]
        opener = pair_key(*question["opener"])
        if not {"pair", "index"} & params.keys() and opener in schedule.positions:
            params = {"pair": [opener]}
        pair, position = schedule.at(params)
        group = self.subcategories[question["subcategory"]]
        return {
            "id": topic + "~" + pair,
            "pair": pair,
            "topic": topic,
            "mode": MODE,
            "category": group["name"],
            "question": question["question"],
            "position": position,
            "total": len(schedule.pairs),
            "people": [self.public_show(show_id) for show_id in pair.split("--", 1)],
        }

    def public_show(self, show_id):
        show = self.shows[show_id]
        return {
            "id": show_id,
            "name": show["name"],
            "field": f"{show['year']} · {show['country']}",
            "poster": show["poster"],
            "poster_credit": show["poster_credit"],
            "bio": [show["premise"]],
        }
