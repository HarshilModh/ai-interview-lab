from rest_framework import serializers

from loans.models import Loan


class LoanSerializer(serializers.ModelSerializer):
    borrowerId = serializers.IntegerField(source="borrower_id")
    amountCents = serializers.IntegerField(source="amount_cents")
    termMonths = serializers.IntegerField(source="term_months")
    annualRateBps = serializers.IntegerField(source="annual_rate_bps")
    annualRatePercent = serializers.SerializerMethodField()
    totalOwedCents = serializers.IntegerField(source="total_owed_cents")
    balanceCents = serializers.IntegerField(source="balance_cents")
    requestedAt = serializers.DateTimeField(source="requested_at")
    fundedAt = serializers.DateTimeField(source="funded_at")
    repaidAt = serializers.DateTimeField(source="repaid_at")

    class Meta:
        model = Loan
        fields = [
            "id", "borrowerId", "amountCents", "termMonths", "annualRateBps", "annualRatePercent", "status",
            "totalOwedCents", "balanceCents", "requestedAt", "fundedAt", "repaidAt",
        ]

    def get_annualRatePercent(self, loan: Loan) -> float:
        """The yearly rate as a percentage, e.g. 7.5 for 750 basis points."""
        return loan.annual_rate_bps / 100


class InstallmentSerializer(serializers.Serializer):
    number = serializers.IntegerField()
    amountCents = serializers.IntegerField(source="amount_cents")
    principalCents = serializers.IntegerField(source="principal_cents")
    interestCents = serializers.IntegerField(source="interest_cents")
