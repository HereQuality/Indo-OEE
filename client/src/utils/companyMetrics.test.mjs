// utils/companyMetrics.js: the Company Level Objective sheet on the website —
// the 12 figures, Lakhs in the boxes / rupees saved, the Auto rows, the Year
// column and what Save sends.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FIGURES, METRICS, LAKH, cellTextOf, companyGrid, figureByKey, figureProblem, fmtFigure, fmtYearly, labelOf, rangeFigure, saveBody, storedOf, typedFigureOk, unitOfFigure, yearlyRows } from './companyMetrics.js'

const L = (lakhs) => lakhs * LAKH
const f = figureByKey
// Apr-22 of the company's sheet, saved in rupees, as January.
const monthly = [
  { month: 1, values: { rmValue: L(200), fgValue: L(77), wipValue: L(175), sales: L(221.93), salary: L(18.75), electricityBill: L(1.47), onTimeDelivery: 90, customerComplaints: 3 } },
  { month: 2, values: { sales: L(300), salary: L(20), onTimeDelivery: 80, customerComplaints: 1 } },
]
const row = (grid, key) => grid.rows.find((r) => r.figure.key === key)

test("the sheet's 12 rows in the company sheet's order; 8 typed, 4 Auto", () => {
  assert.deepEqual(FIGURES.map((x) => x.label), [
    'RM Rs. (Lakhs)', 'FG Rs. (Lakhs)', 'WIP (semi finished) Rs. (Lakhs)', 'Total Inventory Rs. (Lakhs)', 'Total Sales Rs. (Lakhs)', 'Inventory Turnover (Ratio)',
    'Total Salary Rs. (Lakhs)', 'Labour Productivity (Total Salary) Ratio', 'Electricity Bill Rs. (Lakhs)', 'Electricity Performance Ratio', 'On Time Delivery (%)', 'Customer Complaints (Nos.)',
  ])
  assert.deepEqual(METRICS.map((m) => m.key), ['rmValue', 'fgValue', 'wipValue', 'sales', 'salary', 'electricityBill', 'onTimeDelivery', 'customerComplaints'])
})

test('Apr-22 shows like the company sheet: 452, 221.93, 5.9, 11.84, 151.0, 90.0%', () => {
  const g = companyGrid(monthly)
  const shown = (key, i = 0) => fmtFigure(f(key), row(g, key).months[i])
  assert.equal(shown('rmValue'), '200')
  assert.equal(shown('totalInventory'), '452')
  assert.equal(shown('sales'), '221.93')
  assert.equal(shown('inventoryTurnover'), '5.9')
  assert.equal(shown('labourProductivity'), '11.84')
  assert.equal(shown('electricityPerformance'), '151.0')
  assert.equal(shown('onTimeDelivery'), '90.0%')
  assert.equal(shown('customerComplaints'), '3')
  // Whole Lakhs of sales show without decimals; Indian grouping.
  assert.equal(fmtFigure(f('sales'), 300), '300')
  assert.equal(fmtFigure(f('sales'), 125000.5), '1,25,000.5')
  assert.equal(fmtFigure(f('rmValue'), null), '—')
  assert.equal(shown('totalInventory', 1), '—')
})

test('the Year column: money and complaints are totals; stock, % and ratios average the filled months', () => {
  const g = companyGrid(monthly)
  assert.equal(row(g, 'sales').year, 521.93)
  assert.equal(row(g, 'customerComplaints').year, 4)
  assert.equal(row(g, 'onTimeDelivery').year, 85)
  assert.equal(row(g, 'rmValue').year, 200)
  assert.equal(row(g, 'labourProductivity').year.toFixed(2), ((221.93 / 18.75 + 15) / 2).toFixed(2))
  assert.equal(row(g, 'electricityBill').year, 1.47)
  assert.equal(row(g, 'wipValue').months[11], null)
})

test('a box starts with the saved figure in Lakhs; typed Lakhs save as rupees', () => {
  assert.equal(cellTextOf(f('sales'), L(221.93)), '221.93')
  assert.equal(cellTextOf(f('rmValue'), 1234567), '12.34567')
  assert.equal(cellTextOf(f('onTimeDelivery'), 90), '90')
  assert.equal(cellTextOf(f('sales'), null), '')
  assert.equal(storedOf(f('sales'), '221.93'), 22193000)
  assert.equal(storedOf(f('onTimeDelivery'), '87.5'), 87.5)
  assert.equal(storedOf(f('salary'), ' '), null)
})

test('what a box takes and what is wrong with it — by its MOU, like the KPI sheet', () => {
  // Money in Lakhs (the sheet's own MOU): any number.
  for (const ok of ['', '12', '12.', '.5', '221.93', '12.34567']) assert.ok(typedFigureOk(ok, f('sales').mou), ok)
  for (const no of ['-1', '1.2.3', 'abc', '1e5']) assert.ok(!typedFigureOk(no, f('sales').mou), no)
  // %: up to 100, 2 decimals; Nos.: whole numbers.
  assert.ok(typedFigureOk('99.75', '%'))
  assert.ok(!typedFigureOk('101', '%'))
  assert.ok(!typedFigureOk('9.755', '%'))
  assert.ok(typedFigureOk('3', 'Nos.'))
  assert.ok(!typedFigureOk('3.5', 'Nos.'))
  assert.equal(figureProblem(f('sales'), ''), '')
  assert.equal(figureProblem(f('sales'), '.'), 'Type a number')
  assert.equal(figureProblem(f('sales'), '12.34567'), '')
  assert.equal(figureProblem(f('onTimeDelivery'), '101'), "A % can't be over 100")
  assert.equal(figureProblem(f('onTimeDelivery'), '100'), '')
  assert.equal(figureProblem(f('customerComplaints'), '1.5'), 'Nos. is a whole number — no decimals')
  // The pencil's MOU decides: Sales in Rs takes 2 decimals; Complaints as Yes/No.
  assert.equal(figureProblem(f('sales'), '12.345', 'Rs'), 'Rs takes up to 2 decimals')
  assert.equal(figureProblem(f('customerComplaints'), 'Yes', 'Yes/No'), '')
  assert.equal(figureProblem(f('customerComplaints'), '2', 'Yes/No'), 'Pick Yes or No')
  assert.equal(storedOf(f('customerComplaints'), 'Yes', 'Yes/No'), 1)
  assert.equal(storedOf(f('customerComplaints'), '0', 'Yes/No'), 0)
  // A custom MOU takes any number.
  assert.equal(figureProblem(f('onTimeDelivery'), '120', 'Points'), '')
})

test("the pencil's MOU: the heading and how a figure shows follow it; the sheet's MOU keeps the sheet's heading", () => {
  assert.deepEqual(FIGURES.map((x) => x.mou), [
    'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Ratio',
    'Rs. (Lakhs)', 'Ratio', 'Rs. (Lakhs)', 'Ratio', '%', 'Nos.',
  ])
  assert.equal(unitOfFigure(f('sales'), {}), 'Rs. (Lakhs)')
  assert.equal(unitOfFigure(f('sales'), { sales: 'Rs' }), 'Rs')
  assert.equal(labelOf(f('sales')), 'Total Sales Rs. (Lakhs)')
  assert.equal(labelOf(f('sales'), 'Rs. (Lakhs)'), 'Total Sales Rs. (Lakhs)')
  assert.equal(labelOf(f('sales'), 'Rs'), 'Total Sales (Rs)')
  assert.equal(labelOf(f('customerComplaints'), 'Yes/No'), 'Customer Complaints (Yes/No)')
  assert.equal(fmtFigure(f('onTimeDelivery'), 90, '%'), '90.0%')
  assert.equal(fmtFigure(f('customerComplaints'), 1, 'Yes/No'), 'Yes')
  assert.equal(fmtFigure(f('customerComplaints'), 0, 'Yes/No'), 'No')
  const g = companyGrid(monthly, {}, { sales: 'Rs', customerComplaints: 'Yes/No' })
  assert.equal(row(g, 'sales').unit, 'Rs')
  assert.equal(row(g, 'rmValue').unit, 'Rs. (Lakhs)')
  // Figures stay as typed: Sales is still 221.93 (Lakhs) in its new MOU.
  assert.equal(row(g, 'sales').months[0], 221.93)
})

test('the Date: one month or a range — a total or an average its own way', () => {
  const g = companyGrid(monthly)
  assert.equal(rangeFigure(row(g, 'sales'), 1, 2).toFixed(2), '521.93')
  assert.equal(rangeFigure(row(g, 'sales'), 2, 2), 300)
  assert.equal(rangeFigure(row(g, 'onTimeDelivery'), 1, 2), 85)
  assert.equal(rangeFigure(row(g, 'onTimeDelivery'), 3, 12), null)
  assert.equal(rangeFigure(row(g, 'customerComplaints')), 4)
})

test('typed boxes change the Auto rows and the Year at once; Save sends only what changed, in rupees', () => {
  const edits = {
    'sales:1': '221.93', // same as saved → not a change
    'rmValue:2': '100',
    'sales:3': '50',
    'salary:1': '', // clears a saved figure
    'salary:3': '', // already blank → not a change
    'onTimeDelivery:3': '120', // wrong → counted, not used
    'totalInventory:3': '9', // an Auto row is never typed
  }
  const g = companyGrid(monthly, edits)
  assert.deepEqual(g.dirty.map((c) => `${c.key}:${c.month}`).sort(), ['onTimeDelivery:3', 'rmValue:2', 'salary:1', 'sales:3'])
  assert.equal(g.bad, 1)
  assert.equal(row(g, 'totalInventory').months[1], 100)
  assert.equal(row(g, 'inventoryTurnover').months[1], 36)
  assert.equal(row(g, 'sales').year, 571.93)
  assert.equal(row(g, 'onTimeDelivery').months[2], null)
  assert.equal(row(g, 'labourProductivity').months[0], null)
  const good = g.dirty.filter((c) => !figureProblem(f(c.key), c.text))
  assert.deepEqual(saveBody(good), [
    { month: 1, values: { salary: null } },
    { month: 2, values: { rmValue: L(100) } },
    { month: 3, values: { sales: L(50) } },
  ])
  // A Yes/No figure saves 1 / 0.
  const yn = companyGrid(monthly, { 'customerComplaints:2': 'No', 'customerComplaints:3': 'Yes' }, { customerComplaints: 'Yes/No' })
  assert.equal(yn.bad, 0)
  assert.deepEqual(saveBody(yn.dirty, { customerComplaints: 'Yes/No' }), [
    { month: 2, values: { customerComplaints: 0 } },
    { month: 3, values: { customerComplaints: 1 } },
  ])
})

test('the Yearly table: a row per April–March year from summary.yearly, money in Lakhs', () => {
  const rows = yearlyRows([
    { fy: 2022, label: 'Avg 22-23', months: 12, values: { rmValue: L(255.75), sales: L(279.025), labourProductivity: 11.9712, onTimeDelivery: 93.3, customerComplaints: 4.2, totalInventory: null } },
    { fy: 2026, months: 8, values: {} },
    { label: 'no year' },
  ])
  assert.deepEqual(rows.map((r) => [r.fy, r.label, r.months, r.span]), [[2022, 'Avg 22-23', 12, 'Apr 2022 – Mar 2023'], [2026, 'Avg 26-27', 8, 'Apr 2026 – Mar 2027']])
  assert.equal(rows[0].cells.rmValue.toFixed(2), '255.75')
  assert.equal(rows[0].cells.totalInventory, null)
  assert.equal(rows[1].cells.sales, null)
  assert.deepEqual(Object.keys(rows[0].cells), FIGURES.map((x) => x.key))
  assert.deepEqual(yearlyRows(undefined), [])
  // Shown like the sheet's Yearly tab: money to 2 decimals, ratios / % / Nos. as the sheet shows them.
  assert.equal(fmtYearly(f('rmValue'), 255.75), '255.75')
  assert.equal(fmtYearly(f('fgValue'), 75.0833333), '75.08')
  assert.equal(fmtYearly(f('totalInventory'), 556.75), '556.75')
  assert.equal(fmtYearly(f('sales'), 1279.025), '1,279.03')
  assert.equal(fmtYearly(f('salary'), 23.9), '23.9')
  assert.equal(fmtYearly(f('labourProductivity'), 11.9712), '11.97')
  assert.equal(fmtYearly(f('inventoryTurnover'), 6.014), '6.0')
  assert.equal(fmtYearly(f('onTimeDelivery'), 93.3), '93.3%')
  assert.equal(fmtYearly(f('customerComplaints'), 4.2), '4')
  assert.equal(fmtYearly(f('rmValue'), null), '—')
  // A half rounds up as written (279.025 is 279.02499… inside) — the app does the same.
  assert.equal(fmtYearly(f('sales'), 27902500 / LAKH), '279.03')
  assert.equal(fmtFigure(f('sales'), 27902500 / LAKH), '279.03')
  assert.equal(fmtFigure(f('onTimeDelivery'), 92.25), '92.3%')
  // A changed MOU shows the KPI sheet's way.
  assert.equal(fmtYearly(f('rmValue'), 255.75, '%'), fmtFigure(f('rmValue'), 255.75, '%'))
})
