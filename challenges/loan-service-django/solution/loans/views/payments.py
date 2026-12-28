from rest_framework.response import Response
from rest_framework.views import APIView

from loans.ids import parse_id
from loans.serializers.loans import LoanSerializer
from loans.serializers.payments import PaymentSerializer
from loans.services import payment_service
from loans.views.body import field


class LoanPaymentsView(APIView):
    def get(self, request, loan_id: str):
        payments = payment_service.list_payments(request.user, parse_id(loan_id, "id"))
        return Response({"items": PaymentSerializer(payments, many=True).data})

    def post(self, request, loan_id: str):
        loan = payment_service.pay(request.user, parse_id(loan_id, "id"), field(request, "amountCents"))
        return Response(LoanSerializer(loan).data)
