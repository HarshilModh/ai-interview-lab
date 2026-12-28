from rest_framework import serializers

from loans.models import Payment


class PaymentSerializer(serializers.ModelSerializer):
    loanId = serializers.IntegerField(source="loan_id")
    amountCents = serializers.IntegerField(source="amount_cents")
    paidAt = serializers.DateTimeField(source="paid_at")

    class Meta:
        model = Payment
        fields = ["id", "loanId", "amountCents", "paidAt"]
