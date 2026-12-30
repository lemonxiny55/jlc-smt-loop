import fs from 'node:fs';
import path from 'node:path';
import type { CheckReport, LoopRunResult } from '@jlc-smt-loop/core';
import { generateAuditHtmlReport, generateHtmlReport } from './html.js';
import { generateAuditMarkdownReport, generateMarkdownReport } from './markdown.js';

export * from './markdown.js';
export * from './html.js';

export interface WrittenReports {
  runResultPath: string;
  markdownPath: string;
  htmlPath: string;
}

export interface WrittenAuditReports {
  auditResultPath: string;
  markdownPath: string;
  htmlPath: string;
}

export function writeReportFiles(result: LoopRunResult, outDir: string): WrittenReports {
  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });

  const runResultPath = path.join(absOut, 'run-result.json');
  const markdownPath = path.join(absOut, 'report.md');
  const htmlPath = path.join(absOut, 'report.html');

  fs.writeFileSync(runResultPath, JSON.stringify(result, null, 2), 'utf8');
  fs.writeFileSync(markdownPath, generateMarkdownReport(result), 'utf8');
  fs.writeFileSync(htmlPath, generateHtmlReport(result), 'utf8');

  return { runResultPath, markdownPath, htmlPath };
}

export function writeAuditReportFiles(report: CheckReport, outDir: string): WrittenAuditReports {
  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });

  const auditResultPath = path.join(absOut, 'audit-result.json');
  const markdownPath = path.join(absOut, 'report.md');
  const htmlPath = path.join(absOut, 'report.html');

  fs.writeFileSync(auditResultPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(markdownPath, generateAuditMarkdownReport(report), 'utf8');
  fs.writeFileSync(htmlPath, generateAuditHtmlReport(report), 'utf8');

  return { auditResultPath, markdownPath, htmlPath };
}
