(function () {
    // Contract fixture: read only the params named in options.reads (on-load v2 keys the result by them), echo the
    // call input, and say which action ran.
    var reads = options.reads ? String(options.reads).split(',') : [];
    data.label = options.label || 'x';
    data.values = {};
    for (var i = 0; i < reads.length; i++) data.values[reads[i]] = String($sp.getParameter(reads[i]) || '');
    data.input = input || null;
    data.action = context.action || '';
})();
