from rest_framework.test import APIClient


class Api:
    def __init__(self) -> None:
        self.client = APIClient()

    def get(self, path: str):
        return self.client.get(path)

    def post(self, path: str, **body):
        return self.client.post(path, body, format="json")

    def patch(self, path: str, **body):
        return self.client.patch(path, body, format="json")

    def delete(self, path: str):
        return self.client.delete(path)

    def create_list(self, name: str = "Weekend") -> int:
        return self.post("/lists", name=name).json()["id"]

    def add_movies(self, list_id: int, *movie_ids: int) -> None:
        for movie_id in movie_ids:
            self.post(f"/lists/{list_id}/items", movieId=movie_id)
