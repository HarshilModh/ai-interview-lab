from watchlists.models import Watchlist


def get(list_id: int) -> Watchlist | None:
    return Watchlist.objects.filter(pk=list_id).first()


def create(name: str) -> Watchlist:
    return Watchlist.objects.create(name=name)
