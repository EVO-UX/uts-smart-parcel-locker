import { NextResponse } from 'next/server';
export function GET() {
  return NextResponse.json(
    {
      application: 'UTS Smart Parcel Locker',
      status: 'ready',
      espIntegration: process.env.ESP_INTEGRATION_ENABLED === 'true' ? 'enabled' : 'deferred',
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
