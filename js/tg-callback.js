// Telegram sends the student to /tg-callback.html?code=…&state=…  ->  hand it over to the app's hash router.
location.replace(location.pathname.replace(/[^/]*$/, '') + '#/tg-callback' + (location.search || ''));
