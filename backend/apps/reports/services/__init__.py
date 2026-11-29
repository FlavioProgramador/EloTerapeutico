from .appointment_reports import appointments_report
from .financial_reports import financial_report
from .indicators import indicators_report
from .online_scheduling_reports import online_scheduling_report
from .overview import overview_report
from .patient_reports import patients_report

__all__ = [
    "appointments_report",
    "financial_report",
    "online_scheduling_report",
    "indicators_report",
    "overview_report",
    "patients_report",
]
