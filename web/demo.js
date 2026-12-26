/* Saved café answers, used only when there is no AI, as in the public demo.
   The database still runs every query, and the figures are still checked against the results. */
const CAFE_PAID = "(SELECT DISTINCT * FROM orders WHERE status <> 'cancelled')";
const CAFE_INSIGHTS = [
  { question: 'Which drink sells best in the rain?', headline: 'Rain nearly doubles the chai and hurts the cold coffee', action: 'Masala chai goes from 11.7 to 22.2 cups a day when it rains, and cold coffee drops from 13.6 to 4.4. Check the forecast before buying milk and ice.',
    sql: `SELECT o.item, CASE WHEN w.rain_mm > 0 THEN 'Rainy' ELSE 'Dry' END AS weather,\n  ROUND(SUM(o.cups) * 1.0 / COUNT(DISTINCT o.day), 1) AS cups_per_day\nFROM ${CAFE_PAID} o\nJOIN weather w ON w.day = o.day\nGROUP BY 1, 2\nORDER BY 1, 2` },
  { question: 'Which drink earns the most?', headline: 'Cold coffee earns the most, at 27,960 rupees', action: 'It earns more than filter coffee at 17,320, so keep it on the menu even in a rainy month.',
    sql: `SELECT item, SUM(cups * price) AS earned\nFROM ${CAFE_PAID}\nGROUP BY item\nORDER BY earned DESC` },
  { question: 'How do earnings change through the month?', headline: 'The best day earned 3,020 rupees and the slowest 1,100', action: 'Look at what was different on 2026-06-06 and 2026-06-21 before planning staff.',
    sql: `SELECT day, SUM(cups * price) AS earned\nFROM ${CAFE_PAID}\nGROUP BY day\nORDER BY day` },
  { question: 'What do cancelled orders cost?', headline: 'Cancelled filter coffee and cold coffee cost about the same', action: 'They lost 1,840 and 1,800 rupees. Ask why people cancel at the counter.',
    sql: "SELECT item, SUM(cups * price) AS lost\nFROM (SELECT DISTINCT * FROM orders WHERE status = 'cancelled')\nGROUP BY item\nORDER BY lost DESC" }];
/* What the Fixer would change after "Break the data" renames item to product. */
const CAFE_REPAIR = { c: { why: 'The item column is now called product, so I read product and kept the old name for later steps.', sql: "SELECT DISTINCT order_id, day, product AS item, cups, price\nFROM step_a\nWHERE status <> 'cancelled'" } };
const CAFE_PITCH = { title: 'Know what to brew tomorrow', summary: 'This system joins a café\'s orders with the weather. It shows how many cups of each drink sell on a rainy day and on a dry one.',
  problem: 'The owner decides what to stock by feel. The order list has cancelled and repeated entries, so adding it up by hand gives the wrong answer.',
  how: ['It reads every order and each day\'s rain.', 'It removes cancelled and repeated orders.', 'It adds the weather to each order.', 'It works out the average cups per day of each drink, rainy against dry.'],
  next: ['Use it for a full year, to cover every season.', 'Add the cost of ingredients, to see profit and not only sales.', 'Compare the plan with what really sold each week.'] };
