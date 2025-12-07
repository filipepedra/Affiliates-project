import '@testing-library/jest-dom';
import { URL } from 'url';

global.URL = URL as any;

// Manual mock for next/server so API route tests run em Node/Jest
jest.mock('next/server', () => {
  class NextRequest {
    url: string;
    method: string;
    headers: any;
    nextUrl: URL;
    private _body: any;
    constructor(url: string, init?: RequestInit & { body?: any }) {
      this.url = url;
      this.method = init?.method || 'GET';
      this.headers = init?.headers || {};
      this.nextUrl = new URL(url);
      this._body = (init as any)?.body ?? null;
    }
    async json() {
      return this._body;
    }
  }

  const NextResponse = {
    json: (body: any, init?: { status?: number; headers?: Record<string, string> }) => ({
      status: init?.status ?? 200,
      headers: init?.headers || {},
      json: async () => body,
    }),
  } as const;

  return { NextRequest, NextResponse };
});
