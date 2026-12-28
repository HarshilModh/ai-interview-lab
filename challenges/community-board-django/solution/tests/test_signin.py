def sign_in(api, email: str, password: str):
    return api.post("/sessions", email=email, password=password)


def test_the_right_email_and_password_sign_you_in(api):
    res = sign_in(api, "mia@example.com", "mia-password-1")
    assert res.status_code == 200
    assert res.json() == {"userId": 1, "name": "Mia", "role": "member"}


def test_the_email_is_matched_without_regard_to_case(api):
    assert sign_in(api, "Mia@Example.com", "mia-password-1").status_code == 200


def test_a_wrong_password_is_rejected_with_401(api):
    assert sign_in(api, "mia@example.com", "guess").status_code == 401


def test_an_unknown_email_is_rejected_with_401(api):
    assert sign_in(api, "nobody@example.com", "mia-password-1").status_code == 401


def test_board_requests_without_a_user_are_rejected_with_401(api):
    assert api.client.get("/posts").status_code == 401
