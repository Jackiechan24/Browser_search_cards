'use strict';
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer-core');

function launch(options = {}) {
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH;
  if (!executablePath) {
    throw new Error('Set PUPPETEER_EXECUTABLE_PATH or CHROME_PATH to a Chromium / Chrome for Testing executable.');
  }
  return puppeteer.launch({
    executablePath,
    headless: true,
    ...options,
    args: ['--no-sandbox', ...(options.args || [])]
  });
}

module.exports = { launch };
