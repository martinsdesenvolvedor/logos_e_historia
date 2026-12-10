"""Datas históricas: a.C./d.C. sem ano zero, precisão, validação de combinações e ordenação cronológica."""
from django.test import SimpleTestCase

from .historical import date_label, fold, sort_key, validate_date

D = lambda year=None, month=None, day=None, precision="", approx=False, label="": dict(year=year, month=month, day=day, precision=precision, approx=approx, label=label)  # noqa: E731


class HistoricalDateTests(SimpleTestCase):
    def test_labels(self):
        self.assertEqual(date_label(D(1483, 11, 10, "day")), "10 de novembro de 1483")
        self.assertEqual(date_label(D(1517, 10, None, "month")), "outubro de 1517")
        self.assertEqual(date_label(D(354, precision="year")), "354 d.C.")
        self.assertEqual(date_label(D(-4, precision="year", approx=True)), "c. 4 a.C.")
        self.assertEqual(date_label(D(-354, precision="century")), "século IV a.C.")
        self.assertEqual(date_label(D(1225, precision="century")), "século XIII")
        self.assertEqual(date_label(D(1520, precision="decade")), "década de 1520")
        self.assertEqual(date_label(D(1225, precision="year", approx=True)), "c. 1225")
        self.assertEqual(date_label(D(1517, precision="year", label="primavera de 1517")), "primavera de 1517")

    def test_unknown_dates_have_no_label_nor_position(self):
        self.assertEqual(date_label(D()), "")
        self.assertIsNone(sort_key(D()))
        self.assertEqual(validate_date(D(), "Nascimento"), {})

    def test_chronological_order_across_eras(self):
        dates = [D(1483, 11, 10, "day"), D(-4, precision="year"), D(1, precision="year"), D(-1, precision="year"), D(354, 11, 13, "day"), D(-44, 3, 15, "day"), D(-354, precision="century")]
        ordered = sorted(dates, key=sort_key)
        self.assertEqual([date_label(d) for d in ordered], ["século IV a.C.", "15 de março de 44 a.C.", "4 a.C.", "1 a.C.", "1 d.C.", "13 de novembro de 354 d.C.", "10 de novembro de 1483"])

    def test_invalid_combinations(self):
        self.assertIn("year", validate_date(D(0, precision="year"), "X"))  # sem ano zero
        self.assertIn("day", validate_date(D(1500, 2, 30, "day"), "X"))
        self.assertIn("day", validate_date(D(1500, None, 3, "day"), "X"))
        self.assertIn("month", validate_date(D(None, 3, None, "month"), "X"))
        self.assertIn("precision", validate_date(D(1500), "X"))  # ano sem precisão
        self.assertIn("precision", validate_date(D(1500, 3, None, "year"), "X"))
        self.assertIn("year", validate_date(D(None, precision="year"), "X"))

    def test_leap_years_without_year_zero(self):
        self.assertEqual(validate_date(D(1600, 2, 29, "day"), "X"), {})
        self.assertIn("day", validate_date(D(1700, 2, 29, "day"), "X"))
        self.assertEqual(validate_date(D(-1, 2, 29, "day"), "X"), {})  # 1 a.C. = ano astronômico 0 (bissexto)

    def test_fold(self):
        self.assertEqual(fold("Tomás de Aquino"), "tomas de aquino")
        self.assertEqual(fold("JOÃO CALVINO"), "joao calvino")
