"""Stable pairing IDs and a round-robin schedule for the playable roster."""
import json
import random

FEATURED = (
    ("van-gogh-jackson", "van-gogh", "michael-jackson"),
    ("franklin-woods", "benjamin-franklin", "tiger-woods"),
)


def build_rotation(roster_path):
    roster = {person["id"]: person for person in json.loads(roster_path.read_text())}
    featured_pairs = {frozenset((left, right)) for _, left, right in FEATURED}
    rotation = []

    def add(key, left, right):
        rotation.append({"id": key, "people": [roster[left], roster[right]]})

    # Preserve the IDs and ballot slot order of the two existing matchups.
    for key, left, right in FEATURED:
        add(key, left, right)

    order = sorted(roster)
    random.Random(20261219).shuffle(order)
    if len(order) % 2:
        order.append(None)
    half = len(order) // 2
    for _ in range(len(order) - 1):
        for a, b in zip(order[:half], reversed(order[half:])):
            if a is None or b is None or frozenset((a, b)) in featured_pairs:
                continue
            left, right = sorted((a, b))
            key = left + "--" + right
            # Prefer the original entrance direction when it fits both sides.
            if roster[left]["side"] == "right" and roster[right]["side"] == "left":
                left, right = right, left
            add(key, left, right)
        order = [order[0], order[-1], *order[1:-1]]

    return rotation


# Each feature uses the ordinary pairing and its existing ballot.
MAIN_EVENTS = (
    "116-cristiano-ronaldo--117-lionel-messi",
    "067-beyonce--072-rihanna",
    "128-lebron-james--129-stephen-curry",
    "001-mrbeast-jimmy-donaldson--002-khaby-lame",
    "142-lewis-hamilton--143-max-verstappen",
    "086-kendrick-lamar--088-kanye-west-ye",
    "van-gogh-jackson",
    "franklin-woods",
)
