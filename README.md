# Live Sales Board

![tests](https://github.com/Roystan-passanha/live-sales-board/actions/workflows/tests.yml/badge.svg)

A live retail sales dashboard that reads a Google Sheet and refreshes on its own.

**Try it:** https://roystan-passanha.github.io/live-sales-board/

It opens on demo data: a made-up grocery chain with made-up sales arriving every few seconds.

## Connect your own sheet

1. Keep one row per sale in a Google Sheet, with headings in row 1. It needs a date or time column and an amount (or units and unit price). Category, outlet and order number are optional.
2. In the sheet press Share and set General access to "Anyone with the link", Viewer.
3. Paste the sheet's link into "Connect a Google Sheet". The page guesses which column is which and lets you correct it.

The board then re-reads the sheet every 15 seconds to 5 minutes. To show it on another screen, copy the page address; it carries the sheet id.

## What it shows

- Eight headline numbers, each compared with the equal period before: revenue, orders, units, average order value, average unit price, orders per hour, largest order, revenue per outlet.
- Revenue over time with the earlier period as a dashed line, and orders over time.
- Revenue share by category, revenue by outlet, a category table and the latest sales.
- Time windows (today, 24 hours, 7 days, 30 days, all time) and filters by category and outlet.
- A live marker that turns amber when no sale has arrived for a day and red when the sheet cannot be read.

## Privacy

The sheet is read by the visitor's browser, straight from Google. Nothing passes through any other server. The sheet has to be viewable by anyone who has its link, so do not put customer names or other personal data in it.

## Limits

- "Live" means the sheet is re-read on a timer. It is not pushed second by second.
- Google decides how fast a shared sheet's data updates; edits usually appear within a minute.
- Dates typed as text in day/month order are read day first.

## Run it

```
python3 -m http.server 8000
npm test
```

Charts use [Apache ECharts](https://echarts.apache.org/) (Apache-2.0, see `vendor/`). MIT licence.
