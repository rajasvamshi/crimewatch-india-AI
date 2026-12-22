from src.crimewatch import districts


def test_known_cities_fall_in_their_districts():
    assert districts.locate(72.877, 19.076)[1] == "Maharashtra"  # Mumbai
    assert districts.locate(77.209, 28.614)[1] == "Delhi"
    hit = districts.locate(78.486, 17.385)  # Hyderabad
    assert hit and hit[1] == "Telangana"
    assert districts.locate(60.0, 10.0) is None  # Arabian Sea


def test_state_level_points_are_not_tagged():
    rows = [{"lat": 26.85, "lon": 80.95, "precision": "city"}, {"lat": 26.85, "lon": 80.95, "precision": "state"}]
    districts.tag(rows)
    assert rows[0]["district"] == "Lucknow"
    assert "district" not in rows[1]


def test_city_that_is_a_whole_state_is_not_tagged():
    rows = [{"lat": 28.65, "lon": 77.23, "precision": "city", "place": "Delhi", "state": "Delhi"},
            {"lat": 28.61, "lon": 77.21, "precision": "city", "place": "New Delhi, Delhi", "state": "Delhi"}]
    districts.tag(rows)
    assert "district" not in rows[0]
    assert rows[1]["district"] == "New Delhi"


def test_district_state_comes_from_the_boundary():
    rows = [{"lat": 17.08, "lon": 78.20, "precision": "city", "place": "Farrukhnagar, Andhra Pradesh",
             "state": "Andhra Pradesh"}]
    districts.tag(rows)
    assert rows[0]["district_state"] == "Telangana"
