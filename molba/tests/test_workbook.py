from datetime import datetime
from functools import lru_cache
import json
import operator
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from openpyxl import load_workbook
from openpyxl.formula import Tokenizer
from openpyxl.utils.datetime import to_excel

from tools.build_workbook import (
    CONFIRMED, DEBT_END, DEBT_START, FLOW_END, FLOW_START, INCLUDED, LOAN,
    OFFER, PENDING, RECEIPT, ROOT, TRANSFER, WINDFALL, build,
)


def is_number(value):
    return type(value) in (int, float)


def excel_text(value):
    return '' if value is None else str(value)


def comparable(left, right):
    if left is None:
        left = '' if isinstance(right, str) else 0
    if right is None:
        right = '' if isinstance(left, str) else 0
    return tuple((1, item.casefold()) if isinstance(item, str) else (0, item) for item in (left, right))


def matching_rows(criteria):
    ranges, expected = criteria[::2], criteria[1::2]
    return [
        all(operator.eq(*comparable(value, target)) for value, target in zip(row, expected))
        for row in zip(*ranges)
    ]


def sumif_values(values, criteria):
    return sum(value for include, value in zip(matching_rows(criteria), values)
               if include and is_number(value))


FUNCTIONS = {
    'AND': lambda *values: all(values),
    'OR': lambda *values: any(values),
    'IF': lambda condition, yes, no: yes if condition else no,
    'COUNTA': lambda values: sum(value is not None for value in values),
    'COUNTIFS': lambda *criteria: sum(matching_rows(criteria)),
    'FIND': lambda needle, haystack: haystack.index(needle)+1 if needle in haystack else None,
    'ISNUMBER': lambda value: [is_number(item) for item in value] if isinstance(value, list) else is_number(value),
    'LEN': lambda value: len(excel_text(value)),
    'MAX': max,
    'SUMIF': lambda values, target, amounts: sumif_values(amounts, (values, target)),
    'SUMIFS': lambda values, *criteria: sumif_values(values, criteria),
    'SUMPRODUCT': lambda left, right: sum(a*b for a, b in zip(left, right)),
    'TODAY': lambda: to_excel(datetime(2026, 12, 12)),
    'TRIM': lambda value: ' '.join(excel_text(value).split()),
}
COMPARE = {'=': operator.eq, '<': operator.lt, '>': operator.gt,
           '>=': operator.ge, '<=': operator.le}
PRECEDENCE = {'=': 1, '<': 1, '>': 1, '>=': 1, '<=': 1, '&': 2, '+': 3, '-': 3}


def binary(symbol, left, right):
    if isinstance(left, list):
        return [binary(symbol, item, right) for item in left]
    if symbol in COMPARE:
        return COMPARE[symbol](*comparable(left, right))
    if symbol == '&':
        return excel_text(left) + excel_text(right)
    arithmetic = operator.add if symbol == '+' else operator.sub
    return arithmetic(left or 0, right or 0)


class FormulaProbe:
    """Evaluate the Excel formula subset used by the two financial sheets."""

    def __init__(self, workbook):
        self.workbook = workbook

    @lru_cache(maxsize=None)
    def value(self, sheet, coordinate):
        cell = self.workbook[sheet][coordinate]
        if cell.data_type != 'f':
            return cell.value
        tokens = iter(Tokenizer(cell.value).items)
        current = next(tokens, None)

        def consume():
            nonlocal current
            result, current = current, next(tokens, None)
            return result

        def expr(precedence=0):
            token = consume()
            if token.type == 'FUNC':
                args = []
                if current.subtype != 'CLOSE':
                    args.append(expr())
                    while current.type == 'SEP':
                        consume()
                        args.append(expr())
                assert consume().subtype == 'CLOSE'
                result = FUNCTIONS[token.value[:-1]](*args)
            elif token.type == 'PAREN':
                result = expr()
                assert consume().subtype == 'CLOSE'
            elif token.type == 'OPERATOR-PREFIX':
                assert token.value == '-'
                value = expr(4)
                result = [-item for item in value] if isinstance(value, list) else -value
            elif token.subtype == 'NUMBER':
                result = float(token.value)
            elif token.subtype == 'TEXT':
                result = token.value[1:-1].replace('""', '"')
            else:
                assert token.subtype == 'RANGE', token
                target, separator, address = token.value.replace('$', '').rpartition('!')
                target = target.strip("'") if separator else sheet
                if ':' in address:
                    result = [self.value(target, cell.coordinate)
                              for row in self.workbook[target][address] for cell in row]
                else:
                    result = self.value(target, address)

            while current is not None and current.type == 'OPERATOR-INFIX':
                symbol = current.value
                if PRECEDENCE[symbol] < precedence:
                    break
                consume()
                result = binary(symbol, result, expr(PRECEDENCE[symbol] + 1))
            return result

        parsed = expr()
        assert current is None
        return parsed


class WorkbookTests(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scratch = TemporaryDirectory()
        cls.addClassCleanup(cls.scratch.cleanup)
        cls.path = Path(cls.scratch.name) / 'workbook.xlsx'
        cls.metrics = cls.read('research/scale-mac.json')
        build(cls.path, cls.metrics)

    @staticmethod
    def read(relative):
        return json.loads((ROOT / relative).read_text(encoding='utf-8'))

    def test_content_and_links(self):
        wb = load_workbook(self.path)
        sources = self.read('research/sources.json')
        practices = [item for group in ('prosperity', 'molba')
                     for item in self.read(f'data/spells/{group}.json')['spells']]
        self.assertEqual(wb.sheetnames, ['Обзор', 'Личные финансы', 'Мольбы', 'Основной долг',
                                        'Источники', 'Наблюдения', 'Корпус', 'Масштаб'])
        self.assertEqual((len(practices), len(sources), wb['Корпус'].max_row-4), (64, 28, 96))
        self.assertEqual([wb['Корпус'].cell(row, 6).value for row in range(5, 69)],
                         [item['id'] for item in practices])
        self.assertEqual(len({wb['Корпус'].cell(row, 6).value for row in range(5, 101)}), 96)
        lookup = {source['id']: row for row, source in enumerate(sources, 5)}
        for row, source in enumerate(sources, 5):
            self.assertEqual(wb['Источники'].cell(row, 8).hyperlink.target, source['url'])
        for row, practice in enumerate(practices, 5):
            self.assertEqual(wb['Мольбы'].cell(row, 3).value, practice['text'])
            self.assertEqual(wb['Мольбы'].cell(row, 4).value, practice['action'])
            for col, code in enumerate(practice['sources'], 5):
                self.assertEqual(wb['Мольбы'].cell(row, col).hyperlink.location,
                                 f"'Источники'!A{lookup[code]}")
        for ws in wb:
            for row in ws:
                for cell in row:
                    self.assertNotEqual(cell.data_type, 'e')
                    if cell.hyperlink and cell.hyperlink.location:
                        sheet, ref = cell.hyperlink.location.split('!')
                        self.assertIsNotNone(wb[sheet.strip("'")][ref].value)
        for row, metric in enumerate(self.metrics, 5):
            self.assertEqual(wb['Масштаб'].cell(row, 5).value, metric['money_60s'])

    def test_empty_private_fields_and_controls(self):
        wb = load_workbook(self.path)
        for name, start, end, inputs, computed in (
            ('Личные финансы', FLOW_START, FLOW_END, 7, (8,)),
            ('Основной долг', DEBT_START, DEBT_END, 8, (9, 10)),
        ):
            ws = wb[name]
            self.assertTrue(all(ws.cell(row, col).value is None
                                for row in range(start, end+1) for col in range(1, inputs+1)))
            self.assertTrue(all(ws.cell(row, col).data_type == 'f'
                                for row in range(start, end+1) for col in computed))
            rules = ws.data_validations.dataValidation
            self.assertTrue(all(rule.showErrorMessage and rule.errorStyle == 'stop' for rule in rules))
            for coordinate, kind in ((f'B{end}', 'list'), (f'D{end}', 'decimal')):
                self.assertTrue(any(rule.type == kind and coordinate in rule for rule in rules))
            self.assertEqual(ws.auto_filter.ref.split(':')[-1], f'{ws.cell(end, computed[-1]).coordinate}')
        finance = wb['Личные финансы']
        self.assertIsNone(finance['B4'].value)
        self.assertTrue(any('B4' in rule and rule.type == 'list'
                            for rule in finance.data_validations.dataValidation))
        self.assertEqual(wb['Наблюдения']['H32'].data_type, 'f')
        self.assertEqual(len(wb['Наблюдения'].data_validations.dataValidation), 5)
        self.assertTrue(wb.calculation.fullCalcOnLoad)

    def test_financial_examples(self):
        wb = load_workbook(self.path)
        finance, debt = wb['Личные финансы'], wb['Основной долг']
        date = 45000
        flows = [
            (RECEIPT, 'BYN', 100, CONFIRMED, '1'),
            (WINDFALL, 'BYN', 60, CONFIRMED, '2'),
            (OFFER, 'BYN', 900, CONFIRMED, '3'),
            (RECEIPT, 'USD', 40, CONFIRMED, '4'),
            (TRANSFER, 'BYN', 350, CONFIRMED, '5'),
            (LOAN, 'BYN', 700, CONFIRMED, '6'),
            (RECEIPT, 'BYN', 200, PENDING, '7'),
            (RECEIPT, 'BYN', 800, CONFIRMED, ' '),
            (RECEIPT, 'BYN|RUB', 1800, CONFIRMED, '9'),
            (OFFER, None, None, CONFIRMED, '10'),
            (RECEIPT, 'BYN', '700', CONFIRMED, '11'),
            (RECEIPT, 'BYN', -500, CONFIRMED, '12'),
            (OFFER, 'BYN', 42, PENDING, '13'),
        ]
        for row, values in enumerate(flows, FLOW_START):
            for col, value in enumerate((date, *values), 1):
                finance.cell(row, col).value = value
        finance[f'A{FLOW_START+len(flows)}'] = date
        for col, value in enumerate((date, WINDFALL, 'BYN', 20, CONFIRMED, '14'), 1):
            finance.cell(FLOW_END, col).value = value

        snapshots = [
            ('А', 'BYN', date, 1000, 'А1', date+4, 700, 'А2'),
            ('Б', 'BYN', None, None, None, date+4, 210, 'Б2'),
            ('В', 'BYN', date, 900, 'В1', date+4, 1200, 'В2'),
            ('Г', 'BYN', date, 800, 'Г1', date+4, 0, 'Г2'),
            ('А', 'USD', date, 1000, 'Д1', date+4, 600, 'Д2'),
            ('Е', 'BYN', date, 1000, 'Е1', date+4, 900, None),
            ('Ё', 'BYN', date, 1000, 'Ё1', date+4, 800, 'Ё2'),
            ('Ё', 'BYN', date, 1000, 'Ё1', date+4, 800, 'Ё2'),
            ('Ж', 'BYN', date+4, 650, 'Ж1', date, 530, 'Ж2'),
            ('З', 'RUB', None, None, None, date+9, 0, 'З2'),
        ]
        for row, values in enumerate(snapshots, DEBT_START):
            for col, value in enumerate(values, 1):
                debt.cell(row, col).value = value
        for col, value in enumerate(('И', 'BYN', date, 300, 'И1', date+8, 250, 'И2'), 1):
            debt.cell(DEBT_END, col).value = value

        totals = ('A6', 'C6', 'E6', 'G6', 'A8', 'C8', 'E8')
        for currency, expected in (
            ('BYN', [180, 80, 2, 350, 700, 2890, 1150]),
            ('USD', [40, 0, 2, 0, 0, 600, 400]),
            ('RUB', [0, 0, 2, 0, 0, 0, '']),
            (None, ['', '', 2, '', '', '', '']),
            ('BYN|RUB', ['', '', 2, '', '', '', '']),
        ):
            finance['B4'] = currency
            probe = FormulaProbe(wb)
            self.assertEqual([probe.value(finance.title, cell) for cell in totals], expected)
        self.assertEqual(probe.value(finance.title, f'H{FLOW_END}'), INCLUDED)
        self.assertEqual(probe.value(finance.title, f'H{FLOW_START+6}'), PENDING)
        self.assertEqual(probe.value(finance.title, f'H{FLOW_START+8}'), 'Уточните')
        self.assertEqual(probe.value(debt.title, 'I11'), 'Повтор кода')
        self.assertEqual(probe.value(debt.title, 'J13'), '')

    def test_existing_copy_cannot_be_overwritten(self):
        previous = self.path.read_bytes()
        with self.assertRaises(FileExistsError):
            build(self.path, self.metrics)
        self.assertEqual(self.path.read_bytes(), previous)
