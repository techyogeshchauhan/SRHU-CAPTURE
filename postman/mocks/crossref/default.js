// Scoped Crossref fixture derived from research_doi.py's consumed fields.
// No forwarding: unknown calls return 501 instead of reaching the internet.
const http = require('node:http');
http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const doi = pathname.startsWith('/works/') ? pathname.slice('/works/'.length) : '';
  if (req.method !== 'GET' || !doi.startsWith('10.5555/audit-')) {
    res.writeHead(501, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ message: 'Endpoint outside this test contract' }));
  }
  if (doi.endsWith('missing')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ message: 'Resource not found' }));
  }
  if (doi.endsWith('error')) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ message: 'Simulated upstream unavailable' }));
  }
  if (doi.endsWith('bad-json')) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end('<html>Invalid upstream body</html>');
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'ok', 'message-type': 'work', message: {
    DOI: doi, type: 'journal-article', title: ['Simulated research paper'],
    'container-title': ['QA Journal'], author: [{ given: 'QA', family: 'Teacher' }],
    'published-print': { 'date-parts': [[2026, 10, 1]] },
    URL: `https://doi.org/${doi}`
  } }));
}).listen(process.env.PORT || 4909);