# Code Breaker

## Quote database

`quotes.txt` contains 500 standalone quotes, each between 33 and 157 characters
(so every quote clears the 32-character minimum) from 214 authors. The set was
drawn from the popular Goodreads quotes dataset by Abirate
(<https://github.com/Abirate/Creating-dataset-using-Web-Scraping-BeautifulSoup->),
filtered to clean, correctly spaced text, deduplicated, and capped at 160
characters so rounds stay comfortable on a phone.

The game fetches `quotes.txt` when served over HTTP. If the file cannot be
fetched (for example when `index.html` is opened with `file://`), the game
falls back to a small embedded set of quotes in `script.js`.
