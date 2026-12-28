import { NextRequest } from 'next/server';
import { PassThrough } from 'node:stream';
import { createApp } from '../../../../backend/src/app';
import { connectDB } from '../../../../backend/src/config/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const app = createApp();

async function handleRequest(req: NextRequest): Promise<Response> {
  const connected = await connectDB();
  if (!connected) {
    return Response.json(
      { success: false, message: 'Database connection unavailable. Please try again shortly.' },
      { status: 503 }
    );
  }

  const url = new URL(req.url);
  const rawBody =
    req.method !== 'GET' && req.method !== 'HEAD'
      ? Buffer.from(await req.arrayBuffer())
      : Buffer.alloc(0);

  return new Promise<Response>((resolve) => {
    const reqStream = new PassThrough() as any;
    reqStream.url = `${url.pathname}${url.search}`;
    reqStream.originalUrl = `${url.pathname}${url.search}`;
    reqStream.method = req.method;
    reqStream.headers = Object.fromEntries(req.headers.entries());
    reqStream.rawBody = rawBody;
    reqStream.socket = { remoteAddress: req.headers.get('x-forwarded-for') || '127.0.0.1' };

    if (rawBody.length > 0) {
      reqStream.push(rawBody);
    }
    reqStream.push(null);

    const chunks: Buffer[] = [];
    const resHeaders = new Headers();
    let statusCode = 200;
    let settled = false;

    const resStream: any = {
      statusCode: 200,
      headersSent: false,
      setHeader(name: string, value: string | string[]) {
        if (Array.isArray(value)) {
          resHeaders.delete(name);
          value.forEach((v) => resHeaders.append(name, v));
        } else {
          resHeaders.set(name, String(value));
        }
        return this;
      },
      getHeader(name: string) {
        return resHeaders.get(name) ?? undefined;
      },
      removeHeader(name: string) {
        resHeaders.delete(name);
      },
      writeHead(code: number, headers?: Record<string, any>) {
        statusCode = code;
        this.statusCode = code;
        if (headers) {
          for (const [k, v] of Object.entries(headers)) {
            this.setHeader(k, v);
          }
        }
        this.headersSent = true;
        return this;
      },
      write(chunk: any) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return true;
      },
      end(chunk?: any) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        if (!settled) {
          settled = true;
          const finalStatus = this.statusCode || statusCode || 200;
          resolve(new Response(Buffer.concat(chunks), { status: finalStatus, headers: resHeaders }));
        }
      },
      on() {
        return this;
      },
      once() {
        return this;
      },
      emit() {
        return false;
      },
    };

    app(reqStream, resStream);
  });
}

export const GET = handleRequest;
export const POST = handleRequest;
export const PUT = handleRequest;
export const PATCH = handleRequest;
export const DELETE = handleRequest;
export const OPTIONS = handleRequest;
