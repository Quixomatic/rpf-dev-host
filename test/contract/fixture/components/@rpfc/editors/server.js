(function () {
    // Contract fixture: echo what Save sent (the editors' values).
    data.saved = input && input.code !== undefined ? { code: String(input.code), html: String(input.html) } : null;
})();
