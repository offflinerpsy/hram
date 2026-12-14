"""Сборка локального Excel. Файл, в который владелец уже внёс данные, не перезаписывается."""
import argparse
from io import BytesIO
import json
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.hyperlink import Hyperlink

ROOT = Path(__file__).resolve().parents[1]
INK, GOLD, TEAL, PAPER = '112039', 'E9BB75', '0A6867', 'F9F7F2'
WHITE, FOG, GRAY = 'FFFFFF', 'EAF3F3', '4E6579'
TINT = {'Деньги':'F8EDD8', 'Защита':'E7F4F2', 'Удача':'FBF1D9', 'Покой':'F0ECFC', 'Дело':'EAF0F8'}
CURRENCIES = (
    'BYN', 'RUB', 'USD', 'EUR', 'GBP', 'PLN', 'UAH', 'KZT', 'GEL', 'AMD', 'TRY',
    'AED', 'CNY', 'HKD', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'CZK', 'SEK', 'NOK', 'DKK',
    'INR', 'ILS', 'SGD', 'THB', 'BRL', 'MXN', 'ZAR',
)
RECEIPT, WINDFALL, OFFER, TRANSFER, LOAN = (
    'Поступление извне', 'Неожиданное поступление', 'Новое предложение',
    'Между своими счетами', 'Полученный заём',
)
CONFIRMED, PENDING = 'Подтверждено', 'Ожидается'
INCLUDED = 'Учтено'
FLOW_START, FLOW_END = 15, 514
DEBT_START, DEBT_END = 5, 104
MONEY_FORMAT = '#,##0.00##;[Red](#,##0.00##);0.00'


def paint(cell, bg, color=INK, size=11, bold=False, align="left", serif=False):
    cell.fill = PatternFill("solid", fgColor=bg)
    cell.font = Font(name='Georgia' if serif else 'Calibri', size=size, color=color, bold=bold)
    cell.alignment = Alignment(horizontal=align, vertical='center', wrap_text=True, indent=1)
    return cell


def band(ws, row, start, end, value, bg, fg, size=11, bold=False, serif=False):
    if end > start:
        ws.merge_cells(start_row=row, start_column=start, end_row=row, end_column=end)
    return paint(ws.cell(row, start, value), bg, fg, size, bold, serif=serif)


def jump(cell, tab, address='A1'):
    cell.hyperlink = Hyperlink(ref=cell.coordinate, location=f"'{tab}'!{address}",
                               display=str(cell.value), tooltip=f"Открыть лист «{tab}»")


def header(ws, widths, title, lead, headers=None):
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 85
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.orientation = 'landscape'
    ws.page_setup.paperSize = ws.PAPERSIZE_A3
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.tabColor = TEAL
    for col, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(col)].width = width
    count = len(widths)
    band(ws, 1, 1, count, title, INK, GOLD, 20, True, True)
    band(ws, 2, 1, count, lead, FOG, INK, 12)
    ws.row_dimensions[1].height, ws.row_dimensions[2].height = 45, 39
    if headers:
        jump(band(ws, 3, 1, count, 'МОЛЬБА     /     К ОБЗОРУ', PAPER, TEAL, 10, True), 'Обзор')
        ws.row_dimensions[3].height, ws.row_dimensions[4].height = 25, 31
        for i, label in enumerate(headers, 1):
            paint(ws.cell(4,i,label), TEAL, WHITE, 11, True)
        ws.print_title_rows = '1:4'
        ws.freeze_panes = 'B5'


def listing(ws, rows, height=82):
    for idx, values in enumerate(rows, 5):
        ws.row_dimensions[idx].height = height
        for col, value in enumerate(values, 1):
            paint(ws.cell(idx, col, value), PAPER if idx % 2 else WHITE,
                  TEAL if col==1 else INK, 11, col == 1)
    ws.auto_filter.ref = f"A4:{get_column_letter(ws.max_column)}{ws.max_row}"


def validation(ws, area, choices):
    rule = DataValidation(type='list', formula1='"'+','.join(choices)+'"', allow_blank=True,
                          showErrorMessage=True, errorStyle='stop',
                          error="Выберите значение из списка.")
    ws.add_data_validation(rule)
    rule.add(area)


def currency_check(cell):
    codes = '|'.join(CURRENCIES)
    return f'AND(LEN({cell})=3,ISNUMBER(FIND("|"&{cell}&"|","|{codes}|")))'


def date_check(cell):
    return f'AND(ISNUMBER({cell}),{cell}>=1,{cell}<=TODAY())'


def entry_checks(ws, dates, amounts):
    date_rule = DataValidation(type='date', operator='between', formula1='1', formula2='TODAY()',
                               allow_blank=True, showErrorMessage=True, errorStyle='stop',
                               error="Введите дату не позднее сегодняшней.")
    amount_rule = DataValidation(type='decimal', operator='greaterThanOrEqual', formula1='0',
                                 allow_blank=True, showErrorMessage=True, errorStyle='stop',
                                 error="Введите число от нуля или оставьте поле пустым.")
    for rule, areas in ((date_rule, dates), (amount_rule, amounts)):
        ws.add_data_validation(rule)
        for area in areas:
            rule.add(area)


def input_rows(ws, start, end, columns, computed, date_columns, amount_columns):
    for row in range(start, end+1):
        ws.row_dimensions[row].height = 32
        for col in range(1, columns+1):
            bg = FOG if col in computed else WHITE if row % 2 == 0 else PAPER
            cell = paint(ws.cell(row, col), bg, INK if col in computed else TEAL)
            cell.border = Border(bottom=Side(style="hair", color="D6E5E2"))
        for col in date_columns:
            ws[f'{col}{row}'].number_format = 'dd.mm.yyyy'
        for col in amount_columns:
            ws[f'{col}{row}'].number_format = MONEY_FORMAT


def debt_sheet(ws):
    header(ws, [23, 12, 15, 18, 24, 15, 18, 24, 20, 18], 'Основной долг',
           'Одна строка на обязательство и валюту. Запишите остаток основного долга из выписки или справки. '
           'При новом документе обновите последнюю сверку, сохранив первую.',
           ['Код долга', 'Валюта', 'Первая сверка', 'Остаток на первую дату', 'Первый документ',
            'Последняя сверка', 'Текущий остаток', 'Последний документ', 'Сверка', 'Снижение'])
    ws.row_dimensions[2].height = 43
    ws.row_dimensions[4].height = 35
    ws.freeze_panes = 'C5'
    ws.auto_filter.ref = f'A4:J{DEBT_END}'
    input_rows(ws, DEBT_START, DEBT_END, 10, (9, 10), 'CF', 'DGJ')
    validation(ws, f'B{DEBT_START}:B{DEBT_END}', CURRENCIES)
    entry_checks(ws, (f'C{DEBT_START}:C{DEBT_END}', f'F{DEBT_START}:F{DEBT_END}'),
                 (f'D{DEBT_START}:D{DEBT_END}', f'G{DEBT_START}:G{DEBT_END}'))
    for r in range(DEBT_START, DEBT_END+1):
        latest = f'AND(LEN(TRIM(A{r}))>0,{currency_check(f"B{r}")},{date_check(f"F{r}")},' \
                 f'ISNUMBER(G{r}),G{r}>=0,LEN(TRIM(H{r}))>0)'
        unique = f'SUMPRODUCT(--($A${DEBT_START}:$A${DEBT_END}=A{r}),' \
                 f'--($B${DEBT_START}:$B${DEBT_END}=B{r}))=1'
        ws[f'I{r}'] = (f'=IF(COUNTA(A{r}:H{r})=0,"",IF({latest},'
                      f'IF({unique},"Подтверждён","Повтор кода"),"Уточните"))')
        first = f'AND({date_check(f"C{r}")},C{r}<F{r},ISNUMBER(D{r}),D{r}>=0,LEN(TRIM(E{r}))>0)'
        ws[f'J{r}'] = f'=IF(AND(I{r}="Подтверждён",{first}),MAX(0,D{r}-G{r}),"")'


def finance_sheet(ws):
    labels = ['Дата события', 'Вид записи', 'Валюта', 'Сумма', 'Подтверждение',
              'Основание', 'Личная заметка', 'Проверка']
    header(ws, [16, 28, 13, 18, 19, 26, 32, 18], 'Личные финансы',
           'Выберите валюту сводки в B4. Записывайте одно событие один раз. '
           'Укажите подтверждение и короткое основание: например, номер счёта, дату выписки или письмо.')
    ws.sheet_properties.tabColor = GOLD
    jump(band(ws, 3, 1, 4, 'К обзору', PAPER, TEAL, 10, True), 'Обзор')
    jump(band(ws, 3, 5, 8, 'Основной долг · ввести подтверждённые остатки', PAPER, TEAL, 10, True),
         'Основной долг')
    ws.row_dimensions[3].height = 28
    paint(ws['A4'], TEAL, WHITE, bold=True).value = 'Валюта'
    paint(ws['B4'], 'F8EDD8', INK, 15, True, 'center')
    band(ws, 4, 3, 8, 'Суммы за все внесённые даты. Предложения считаются в штуках по всем валютам.',
         FOG, INK)
    ws.row_dimensions[4].height = 32
    validation(ws, 'B4', CURRENCIES)

    amounts = f'D{FLOW_START}:D{FLOW_END}'
    kinds = f'B{FLOW_START}:B{FLOW_END}'
    currencies = f'C{FLOW_START}:C{FLOW_END}'
    flags = f'H{FLOW_START}:H{FLOW_END}'
    debt_curr = f"'Основной долг'!B{DEBT_START}:B{DEBT_END}"
    debt_flag = f"'Основной долг'!I{DEBT_START}:I{DEBT_END}"
    debt_amount = f"'Основной долг'!G{DEBT_START}:G{DEBT_END}"
    debt_change = f"'Основной долг'!J{DEBT_START}:J{DEBT_END}"

    def flow_sum(kind):
        return f'SUMIFS({amounts},{kinds},"{kind}",{currencies},$B$4,{flags},"{INCLUDED}")'

    def per_currency(expr):
        return f'=IF({currency_check("$B$4")},{expr},"")'

    latest = f'COUNTIFS({debt_curr},$B$4,{debt_flag},"Подтверждён")'
    comparable = f'SUMPRODUCT(--({debt_curr}=$B$4),--ISNUMBER({debt_change}))'
    metrics = [
        ('Поступления извне', per_currency(f'{flow_sum(RECEIPT)}+{flow_sum(WINDFALL)}')),
        ('Из них неожиданные', per_currency(flow_sum(WINDFALL))),
        ('Новые предложения', f'=COUNTIFS({kinds},"{OFFER}",{flags},"{INCLUDED}")'),
        ('Между своими счетами', per_currency(flow_sum(TRANSFER))),
        ('Полученные займы', per_currency(flow_sum(LOAN))),
        ('Подтверждённый остаток долга',
         per_currency(f'IF({latest}>0,SUMIFS({debt_amount},{debt_curr},$B$4,{debt_flag},"Подтверждён"),"")')),
        ('Подтверждённое снижение долга',
         per_currency(f'IF({comparable}>0,SUMIF({debt_curr},$B$4,{debt_change}),"")')),
    ]
    for i, (label, formula) in enumerate(metrics):
        row = 5 + (i // 4) * 2
        col = 1 + (i % 4) * 2
        band(ws, row, col, col+1, label, TEAL, WHITE, 11, True)
        cell = band(ws, row+1, col, col+1, formula, FOG, INK, 19, True)
        cell.number_format = '0' if i == 2 else MONEY_FORMAT
    band(ws, 9, 7, 8, 'Снижение считается по долгам с двумя сверками. Вид расчёта описан ниже.',
         PAPER, INK, 10)
    for row, height in ((5, 28), (6, 34), (7, 28), (8, 34), (9, 35)):
        ws.row_dimensions[row].height = height
    notes = [
        'Поступления извне включают неожиданные деньги. Предложения, полученные займы и переводы между своими счетами имеют отдельные итоги.',
        'Если предложение оплатили, добавьте поступление отдельной строкой. Пока денег нет, предложение учитывается только как событие.',
        'Остаток берётся из последнего документа. Снижение складывает только уменьшившийся основной долг по обязательствам с двумя сверками на разные даты.',
        'Шаблон рассчитан на 500 записей и 100 обязательств. Финансовые суммы и основания вводятся вручную и хранятся в вашей копии.',
    ]
    # Keep notes compact so the input table starts within the first view.
    for row, note in enumerate(notes, 10):
        band(ws, row, 1, 8, note, PAPER if row % 2 else FOG, INK, 10)
        ws.row_dimensions[row].height = 23
    for col, label in enumerate(labels, 1):
        paint(ws.cell(FLOW_START-1, col, label), TEAL, WHITE, bold=True)
    ws.row_dimensions[FLOW_START-1].height = 31
    ws.freeze_panes = f'A{FLOW_START}'
    ws.print_title_rows = f'1:{FLOW_START-1}'
    ws.auto_filter.ref = f'A{FLOW_START-1}:H{FLOW_END}'
    input_rows(ws, FLOW_START, FLOW_END, 8, (8,), 'A', 'D')
    validation(ws, f'B{FLOW_START}:B{FLOW_END}', (RECEIPT, WINDFALL, OFFER, TRANSFER, LOAN))
    validation(ws, f'C{FLOW_START}:C{FLOW_END}', CURRENCIES)
    validation(ws, f'E{FLOW_START}:E{FLOW_END}', (CONFIRMED, PENDING))
    entry_checks(ws, (f'A{FLOW_START}:A{FLOW_END}',), (f'D{FLOW_START}:D{FLOW_END}',))
    for r in range(FLOW_START, FLOW_END+1):
        kind = ','.join(f'B{r}="{name}"' for name in (RECEIPT, WINDFALL, OFFER, TRANSFER, LOAN))
        currency = currency_check(f'C{r}')
        amount = f'AND({currency},ISNUMBER(D{r}),D{r}>0)'
        offer_without_price = f'AND(B{r}="{OFFER}",D{r}="",OR(C{r}="",{currency}))'
        ready = f'AND({date_check(f"A{r}")},OR({kind}),OR({amount},{offer_without_price}),LEN(TRIM(F{r}))>0)'
        ws[f'H{r}'] = (f'=IF(COUNTA(A{r}:G{r})=0,"",IF(E{r}="{PENDING}","Ожидается",'
                      f'IF(AND(E{r}="{CONFIRMED}",{ready}),"{INCLUDED}","Уточните")))')


def build(path, metrics=None):
    if path.exists():
        raise FileExistsError(f"Укажите новый путь, чтобы не затереть наблюдения: {path}")
    sources = json.loads((ROOT / "research/sources.json").read_text(encoding='utf-8'))
    spell_directory = ROOT / "data/spells"
    priority = ('prosperity', 'molba')
    base_groups = [
        json.loads((spell_directory / f'{stem}.json').read_text(encoding='utf-8'))
        for stem in priority
    ]
    practices = [item for group in base_groups for item in group['spells']]
    source_paths = sorted(spell_directory.glob('*.json'))
    groups = base_groups + [
        json.loads(source.read_text(encoding='utf-8'))
        for source in source_paths if source.stem not in (*priority, 'gemma')
    ]
    all_texts = []
    for group in groups:
        for item in group['spells']:
            all_texts.append((item['title'], group['tradition'], item['text'], item['cycles'],
                              ', '.join(item['intentions']), item['id']))
    wb = Workbook()
    home = wb.active
    home.title='Обзор'
    wb.properties.title='Мольба · Деньги, практики и наблюдения'
    wb.properties.creator='Мольба'
    finance, p, debt, ref, log, cat = (wb.create_sheet(name) for name in
                        ('Личные финансы', 'Мольбы', 'Основной долг', 'Источники', 'Наблюдения', 'Корпус'))
    finance_sheet(finance)
    debt_sheet(debt)
    header(home,[22,21,21,21,21,23], 'Мольба     /     Деньги и практики',
           'Одна мольба, один посильный шаг. Записывайте реальные события по документам, а личные впечатления вносите в наблюдения.')
    home.sheet_properties.tabColor=GOLD
    for start, end, value, caption in [(1,2,len(base_groups[0]['spells']),'Денежные мольбы'),
                                     (3,4,len(sources),'Проверяемые источники'),
                                     (5,6,len(all_texts),'Тексты в основном корпусе')]:
        band(home,4,start,end,value,INK,GOLD,23,True,True)
        band(home,5,start,end,caption,INK,WHITE,11)
    home.row_dimensions[4].height=36
    home.row_dimensions[5].height=28
    sections=[
        ('Личные финансы','Поступления, неожиданные деньги, предложения, свои переводы и займы. Сводка по выбранной валюте.'),
        ('Мольбы','Сначала денежные практики, затем другие темы. У каждой есть посильный шаг и ссылки на источники.'),
        ('Основной долг','Остаток из последнего документа и снижение между двумя подтверждёнными сверками.'),
        ('Источники','Что нашли исследователи и хранители коллекций, какие у вывода границы и как он повлиял на проект.'),
        ('Наблюдения','Четыре недели для личных заметок. Заполняйте и спокойные дни. Записи хранятся только в этой копии.'),
        ('Корпус','Исходные адаптации и новые тексты. Число повторов показывает, как их считает симуляция.')]
    if metrics:
        sections.append(('Масштаб','Результаты изолированных запусков на Mac. Реальные измерения вычислений и записи на диск.'))
    for i, (tab, desc) in enumerate(sections,7):
        home.row_dimensions[i].height=41
        jump(band(home,i,1,2,tab,TEAL,WHITE,13,True),tab)
        band(home,i,3,6,desc,PAPER if i%2 else FOG,INK,11)
    band(home,15,1,6,'Наблюдения за четыре недели',INK,GOLD,15,True,True)
    home.row_dimensions[15].height=36
    for col, text in enumerate(['Чтение','Дней с ответом','Шаг сделан','Доля шагов','Спокойствие¹','Возможности²'],1):
        paint(home.cell(16,col,text),TEAL,WHITE,11,True)
    home.row_dimensions[16].height=34
    for row,mode in ((17,"Да"),(18,"Нет")):
        home.row_dimensions[row].height=32
        values = [mode,
                  f'=C{row}+COUNTIFS(Наблюдения!B5:B32,A{row},Наблюдения!E5:E32,"Нет")',
                  f'=COUNTIFS(Наблюдения!B5:B32,A{row},Наблюдения!E5:E32,"Да")',
                  f'=IF(B{row}=0,"",C{row}/B{row})',
                  f'=IFERROR(AVERAGEIF(Наблюдения!B5:B32,A{row},Наблюдения!H5:H32),"")',
                  f'=IF(COUNTIFS(Наблюдения!B5:B32,A{row},Наблюдения!I5:I32,"<>")=0,"",SUMIF(Наблюдения!B5:B32,A{row},Наблюдения!I5:I32))']
        for col,v in enumerate(values,1):
            paint(home.cell(row,col,v),FOG if row==17 else PAPER,INK,12,True,'center')
        home[f"D{row}"].number_format="0%"
        home[f"E{row}"].number_format='+0.0;-0.0;0.0'
    for idx,note in enumerate([
        '¹ Среднее изменение спокойствия по шкале 0–10. Учитываются только дни с обеими оценками.',
        '² Сумма отмеченных возможностей. Не сравнивайте суммы за периоды разной длины без поправки на число дней.',
        'Доля шагов считается только по ответам «Да» и «Нет» в графе «Сделан?». Оставьте пропуски пустыми, наблюдаемый ноль запишите цифрой.',
        'Сравнение описывает личный опыт. На результат могут влиять обстоятельства и выбор дней.'],20):
        band(home,idx,1,6,note,FOG if idx<23 else INK,GRAY if idx<23 else WHITE)
        home.row_dimensions[idx].height=33
    home.print_area="A1:F23"
    header(ref,[12,20,32,32,51,47,43,19], 'Источники     /     происхождение и границы',
           'R — исследования. H — история и музейные предметы. P — финансовые и прикладные руководства. '
           'L — материалы по обучению и проверке моделей. В последнем столбце открывается источник.',
           ['Код','Тема','Издание или фонд','Что изучали','Что установлено','Предел вывода','Применение','Источник'])
    ref.row_dimensions[2].height = 45
    listing(ref,[[s[k] for k in ('id','theme','source','kind','finding','limit','application')]+['Открыть'] for s in sources],112)
    ref.sheet_view.zoomScale=70
    lookup={}
    for row, source in enumerate(sources,5):
        lookup[source['id']]=row
        cell=paint(ref[f'H{row}'],TEAL,WHITE,11,True)
        cell.hyperlink=source['url']
        if source['id'].startswith('H'):
            paint(ref[f'A{row}'],'F8EDD8','764F1F',11,True)
    header(p,[24,27,60,55,13,13], 'Авторские мольбы     /     деньги и другие темы',
           'Читайте в удобном темпе. Выберите посильный шаг. Нажмите на код, чтобы увидеть источник и границы применимости. Тексты созданы для проекта.',
           ['Тема','Название','Мольба','Посильный шаг','Опора 1','Опора 2'])
    listing(p,[[s.get('focus',s['theme']), s['title'], s['text'], s['action'], *s['sources']] for s in practices],88)
    for row, item in enumerate(practices,5):
        paint(p[f'A{row}'],TINT[item['theme']],INK,11,True)
        paint(p[f'C{row}'],PAPER if row%2 else WHITE,INK,11,False,serif=True)
        for col,code in zip('EF',item['sources']):
            jump(paint(p[f'{col}{row}'],FOG,TEAL,11,True),'Источники','A'+str(lookup[code]))
    header(log,[17,16,22,38,17,16,16,16,20,47], 'Наблюдения     /     четыре недели',
           'Шкала спокойствия от 0 до 10. 0 — совсем неспокойно, 10 — очень спокойно. «Нет» в столбце B означает день без чтения. Пропуск означает отсутствие записи.',
           ['Дата','Чтение','Тема','Намеченный шаг','Сделан?','До','После','Изменение','Возможности','Что произошло, включая помехи'])
    log.freeze_panes='C5'
    for row in range(5,33):
        log.row_dimensions[row].height=43
        for col in range(1,11):
            c=paint(log.cell(row,col),PAPER if row%2 else WHITE,TEAL)
            c.border=Border(bottom=Side(style="hair",color="D6E5E2"))
        log[f'A{row}'].number_format='dd.mm.yyyy'
        c=log[f'H{row}']
        c.value=f'=IF(COUNT(F{row}:G{row})=2,G{row}-F{row},"")'
        paint(c,FOG,INK,11,True)
        c.number_format='+0;-0;0'
    validation(log,'B5:B32',['Да','Нет'])
    validation(log,'E5:E32',['Да','Нет'])
    validation(log,'C5:C32',list(TINT))
    for area, maximum in [('F5:G32',10),('I5:I32',1000000)]:
        rule=DataValidation(type='whole',operator='between',formula1=0,formula2=maximum,
                            allow_blank=True,showErrorMessage=True)
        rule.error=f"Допустимы целые числа от 0 до {maximum}."
        log.add_data_validation(rule)
        rule.add(area)
    log.auto_filter.ref="A4:J32"
    header(cat,[34,31,71,16,39,25], 'Основной корпус     /     тексты и мотивы',
           'Денежные тексты стоят первыми. В корпус также входят авторские мольбы, свободные адаптации, отрывки и современные варианты.',
           ['Название','Раздел','Текст','Повторы','Намерения движка','Код'])
    listing(cat,all_texts,100)
    for idx, data in enumerate(all_texts,5):
        cat.row_dimensions[idx].height=max(85, 18 * (len(data[2])//57 + data[2].count('\n')+2))
    if metrics:
        perf=wb.create_sheet("Масштаб")
        header(perf,[15,14,17,19,19,16,15,16,15,15,15], 'Масштаб     /     результаты испытания',
               'По одному запуску на Mac для каждого размера. Полный корпус, пустая временная база, без личного профиля. '
               '60-секундное окно начинается после старта.',
               ['Голоса','Время, с','События','События за 60 с','Денежные темы за 60 с','Повторы',
                'Детально','CPU, с','Ядро, %','Пик, МиБ','Текстов'])
        perf.row_dimensions[4].height=40
        keys=['voices','seconds','total','events_last_60s','money_60s','cycles','sampled','cpu_s',
              'one_core_percent','peak_mib_process','corpus_size']
        listing(perf,[[entry[k] for k in keys] for entry in metrics],41)
        note_row = 6 + len(metrics)
        reconciled = 'Счётчики сверены с базой. ' if all(entry.get('reconciled') for entry in metrics) else ''
        band(perf,note_row,1,11,reconciled + 'Подробно сохраняется до одного события за десять секунд. '
             'Остальные собраны в суммы по намерениям.',FOG,INK)
        band(perf,note_row+1,1,11,'Проценты CPU указаны от одного ядра. «Денежные темы» — число завершённых '
             'событий симуляции. Денежные суммы в этой таблице отсутствуют.',PAPER,GRAY)
        perf.row_dimensions[note_row].height=perf.row_dimensions[note_row+1].height=38
    wb.active = 0
    output = BytesIO()
    wb.save(output)
    with path.open('xb') as destination:
        destination.write(output.getbuffer())


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--out',type=Path,default=ROOT/'research/Molba-Finance.xlsx')
    cli.add_argument('--metrics',type=Path,default=ROOT/'research/scale-mac.json')
    arg=cli.parse_args()
    build(arg.out, json.loads(arg.metrics.read_text(encoding='utf-8')))
