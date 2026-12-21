"""Poster-based title matchups with one ballot per question and pair."""

from topics import Schedule, load, pair_key

class PosterMatchups:
    def __init__(self, path, *, category, mode):
        data = load(path)
        self.category = category
        self.mode = mode
        self.titles = {item["id"]: item for item in data["titles"] if item.get("poster")}
        self.subcategories = {group["id"]: group for group in data["subcategories"]}
        self.questions = {}
        self.schedules = {}
        for question in data["questions"]:
            topic = question["id"]
            starters = [pair_key(*starter) for starter in question.get("starters", ())]
            schedule = Schedule(self.titles.keys() & set(question["eligible"]), topic, starters)
            if schedule.pairs:
                self.questions[topic] = question
                self.schedules[topic] = schedule

    def catalog(self):
        return [
            {"id": topic, "category": self.category, "question": question["question"],
             "mode": self.mode, "subcategory": self.subcategories[question["subcategory"]]}
            for topic, question in self.questions.items()
        ]

    def ballot_exists(self, ballot):
        topic, _, pair = ballot.partition("~")
        return topic in self.schedules and pair in self.schedules[topic].positions

    def lineup(self, params):
        topic = params["topic"][0]
        question = self.questions[topic]
        if params.get("mode", [self.mode])[0] != self.mode:
            raise ValueError("Unknown poster matchup mode")
        schedule = self.schedules[topic]
        if not {"pair", "index"} & params.keys():
            if "opener" in question:
                opener = pair_key(*question["opener"])
                if opener in schedule.positions:
                    params = {"pair": [opener]}
            else:
                params = {"index": ["0"]}
        pair, position = schedule.at(params)
        group = self.subcategories[question["subcategory"]]
        return {
            "id": topic + "~" + pair,
            "pair": pair,
            "topic": topic,
            "mode": self.mode,
            "category": group["name"],
            "question": question["question"],
            "position": position,
            "total": len(schedule.pairs),
            "people": [self.public_title(title_id) for title_id in pair.split("--", 1)],
        }

    def public_title(self, title_id):
        title = self.titles[title_id]
        return {
            "id": title_id,
            "name": title["name"],
            "field": f"{title['year']} · {title['country']}",
            "poster": title["poster"],
            "poster_credit": title["poster_credit"],
            "bio": [title["premise"], title["impact"]] if title.get("impact") else [title["premise"]],
        }
