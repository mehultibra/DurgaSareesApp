'use strict';
const fs = require('fs');
const path = require('path');

const src = path.resolve(__dirname, '..', 'www', 'pdf_report_spec.js');
const dst = path.resolve(__dirname, 'pdf_report_spec.js');
fs.copyFileSync(src, dst);
console.log('Synced shared pdf_report_spec.js -> functions/pdf_report_spec.js');

