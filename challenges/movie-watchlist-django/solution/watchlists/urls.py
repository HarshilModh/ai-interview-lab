from django.urls import path

from watchlists.views.lists import (
    ItemCollectionView, ItemDetailView, ListCollectionView, ListDetailView, RecommendationsView,
)
from watchlists.views.movies import MovieDetailView, MovieListView

urlpatterns = [
    path("movies", MovieListView.as_view()),
    path("movies/<str:movie_id>", MovieDetailView.as_view()),
    path("lists", ListCollectionView.as_view()),
    path("lists/<str:list_id>", ListDetailView.as_view()),
    path("lists/<str:list_id>/items", ItemCollectionView.as_view()),
    path("lists/<str:list_id>/items/<str:movie_id>", ItemDetailView.as_view()),
    path("lists/<str:list_id>/recommendations", RecommendationsView.as_view()),
]
