from django.urls import path

from loans.views.loans import LoanCollectionView, LoanDetailView, LoanFundingView, LoanScheduleView
from loans.views.payments import LoanPaymentsView

urlpatterns = [
    path("loans", LoanCollectionView.as_view()),
    path("loans/<str:loan_id>", LoanDetailView.as_view()),
    path("loans/<str:loan_id>/schedule", LoanScheduleView.as_view()),
    path("loans/<str:loan_id>/fund", LoanFundingView.as_view()),
    path("loans/<str:loan_id>/payments", LoanPaymentsView.as_view()),
]
