import re

MIA_EMAIL = "mia@example.com"


def set_password(api, token: str, password: str = "a-brand-new-one"):
    return api.post(f"/password-resets/{token}", password=password)


def sign_in(api, password: str):
    return api.post("/sessions", email=MIA_EMAIL, password=password)


def test_asking_for_a_reset_answers_202_and_emails_a_link_to_the_account(api):
    assert api.post("/password-resets", email=MIA_EMAIL).status_code == 202
    [email] = api.emails_to(MIA_EMAIL)
    assert re.search(r"token=[0-9a-f]{32}", email.body)


def test_asking_to_reset_an_unknown_email_answers_the_same_as_a_known_one(api):
    known = api.post("/password-resets", email=MIA_EMAIL)
    unknown = api.post("/password-resets", email="nobody@example.com")
    assert unknown.status_code == 202
    assert unknown.json() == known.json()
    assert api.emails_to("nobody@example.com") == []


def test_asking_without_an_email_is_rejected_with_400(api):
    assert api.post("/password-resets").status_code == 400


def test_a_reset_link_sets_a_new_password(api):
    assert set_password(api, api.reset_token(MIA_EMAIL), "a-brand-new-one").status_code == 204
    assert sign_in(api, "a-brand-new-one").status_code == 200
    assert sign_in(api, "mia-password-1").status_code == 401


def test_a_reset_link_works_only_once(api):
    token = api.reset_token(MIA_EMAIL)
    assert set_password(api, token, "first-new-password").status_code == 204
    assert set_password(api, token, "second-new-password").status_code == 400
    assert sign_in(api, "first-new-password").status_code == 200


def test_a_reset_link_still_works_just_before_30_minutes_have_passed(api):
    token = api.reset_token(MIA_EMAIL)
    api.clock.advance(minutes=29)
    assert set_password(api, token).status_code == 204


def test_a_reset_link_stops_working_after_30_minutes(api):
    token = api.reset_token(MIA_EMAIL)
    api.clock.advance(minutes=31)
    assert set_password(api, token).status_code == 400
    assert sign_in(api, "mia-password-1").status_code == 200


def test_asking_for_a_new_link_makes_the_earlier_one_stop_working(api):
    first = api.reset_token(MIA_EMAIL)
    api.reset_token(MIA_EMAIL)
    assert set_password(api, first).status_code == 400


def test_the_newest_link_works_after_asking_twice(api):
    api.reset_token(MIA_EMAIL)
    assert set_password(api, api.reset_token(MIA_EMAIL)).status_code == 204


def test_a_new_password_shorter_than_8_characters_is_rejected(api):
    assert set_password(api, api.reset_token(MIA_EMAIL), "short").status_code == 400
    assert sign_in(api, "mia-password-1").status_code == 200


def test_an_unknown_reset_link_is_rejected_with_400(api):
    assert set_password(api, "0123456789abcdef0123456789abcdef").status_code == 400
