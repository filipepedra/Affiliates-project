import '@testing-library/jest-dom';
import { URL } from 'url';

global.URL = URL as any;

// Manual mock for next/server so API route tests run em Node/Jest
jest.mock('next/server', () => {
  class NextRequest {
    url: string;
    method: string;
    headers: Headers;
    nextUrl: URL;
    private _body: unknown;
    constructor(url: string, init?: RequestInit & { body?: unknown }) {
      this.url = url;
      this.method = init?.method || 'GET';
      this.headers = new Headers(init?.headers);
      this.nextUrl = new URL(url);
      this._body = init?.body ?? null;
    }
    async json() {
      return this._body;
    }
  }

  class NextResponse {
    status: number;
    headers: Record<string, string>;
    private _body: unknown;

    constructor(body?: unknown, init?: { status?: number; headers?: Record<string, string> }) {
      this._body = body;
      this.status = init?.status ?? 200;
      this.headers = init?.headers || {};
    }

    static json(body: unknown, init?: { status?: number; headers?: Record<string, string> }) {
      return new NextResponse(body, init);
    }

    async json() {
      return this._body;
    }
  }

  return { NextRequest, NextResponse };
});
