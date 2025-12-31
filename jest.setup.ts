import "dotenv/config";
import "whatwg-fetch";
import "@testing-library/jest-dom";
import { URL } from "url";

declare global {
  var URL: typeof import("url").URL;
}

global.URL = URL;

// Manual mock for next/server so API route tests run em Node/Jest
jest.mock("next/server", () => {
  class NextRequest {
    url: string;
    method: string;
    headers: Headers;
    nextUrl: URL;
    private _body: unknown;
    constructor(url: string, init?: RequestInit & { body?: unknown }) {
      // Simplify the request body for tests; real Next.js streams it.
      this.url = url;
      this.method = init?.method || "GET";
      this.headers = new Headers(init?.headers);
      this.nextUrl = new URL(url);
      this._body = init?.body ?? null;
    }
    async json() {
      if (typeof this._body === "string") {
        return JSON.parse(this._body);
      }
      return this._body;
    }
  }

  class NextResponse {
    status: number;
    headers: Record<string, string>;
    private _body: unknown;

    constructor(
      body?: unknown,
      init?: { status?: number; headers?: Record<string, string> }
    ) {
      this._body = body;
      this.status = init?.status ?? 200;
      this.headers = init?.headers || {};
    }

    static json(
      body: unknown,
      init?: { status?: number; headers?: Record<string, string> }
    ) {
      return new NextResponse(body, init);
    }

    async json() {
      return this._body;
    }
  }

  return { NextRequest, NextResponse };
});
