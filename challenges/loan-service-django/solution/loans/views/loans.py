from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from loans.ids import parse_id
from loans.serializers.loans import InstallmentSerializer, LoanSerializer
from loans.services import loan_service
from loans.views.body import field


class LoanCollectionView(APIView):
    def get(self, request):
        loans = loan_service.list_loans(request.user, request.query_params.get("status"))
        return Response({"items": LoanSerializer(loans, many=True).data})

    def post(self, request):
        loan = loan_service.request_loan(
            request.user,
            amount_cents=field(request, "amountCents"),
            term_months=field(request, "termMonths"),
            annual_rate_bps=field(request, "annualRateBps"),
        )
        return Response(LoanSerializer(loan).data, status=status.HTTP_201_CREATED)


class LoanDetailView(APIView):
    def get(self, request, loan_id: str):
        loan = loan_service.require_visible(request.user, parse_id(loan_id, "id"))
        return Response(LoanSerializer(loan).data)


class LoanScheduleView(APIView):
    def get(self, request, loan_id: str):
        schedule = loan_service.get_schedule(request.user, parse_id(loan_id, "id"))
        return Response({"installments": InstallmentSerializer(schedule, many=True).data})


class LoanFundingView(APIView):
    def post(self, request, loan_id: str):
        loan = loan_service.fund(request.user, parse_id(loan_id, "id"))
        return Response(LoanSerializer(loan).data)
