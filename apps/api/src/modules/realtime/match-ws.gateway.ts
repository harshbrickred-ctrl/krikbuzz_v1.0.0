import type { IncomingMessage } from 'node:http';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
} from '@nestjs/websockets';
import { RawData, WebSocket } from 'ws';
import { ERROR_CODES } from '@krikbuzz/api-contracts';
import type { WsErrorEvent, WsPongEvent } from '@krikbuzz/shared-types';
import { JwtTokenService } from '../auth/jwt-token.service';
import { MatchLookupService } from '../matches/match-lookup.service';
import { MatchHubService } from './match-hub.service';

@WebSocketGateway({ path: '/ws' })
export class MatchWsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    private readonly jwtTokenService: JwtTokenService,
    private readonly matchLookup: MatchLookupService,
    private readonly hub: MatchHubService,
  ) {}

  async handleConnection(client: WebSocket, req: IncomingMessage): Promise<void> {
    const parsedUrl = this.parseRequestUrl(req);
    const token = this.extractToken(req, parsedUrl);

    if (!token) {
      this.rejectSocket(client, ERROR_CODES.UNAUTHORIZED, 'Valid JWT required');
      return;
    }

    let userId: string;
    try {
      const user = this.jwtTokenService.verify(token);
      userId = user.id;
    } catch {
      this.rejectSocket(client, ERROR_CODES.UNAUTHORIZED, 'Valid JWT required');
      return;
    }

    const rawSince = parsedUrl.searchParams.get('since');
    const since = this.parseSince(rawSince);
    if (since === null) {
      this.rejectSocket(
        client,
        ERROR_CODES.INVALID_SINCE,
        'Query parameter "since" must be a non-negative integer',
      );
      return;
    }

    const matchIdParam = parsedUrl.searchParams.get('matchId')?.trim();
    if (!matchIdParam) {
      this.rejectSocket(client, ERROR_CODES.MATCH_NOT_FOUND, 'Match not found');
      return;
    }

    let match: { id: string; slug: string };
    try {
      const found = await this.matchLookup.findByIdOrSlug(matchIdParam);
      match = { id: found.id, slug: found.slug };
    } catch {
      this.rejectSocket(client, ERROR_CODES.MATCH_NOT_FOUND, 'Match not found');
      return;
    }

    // Attach client message, heartbeat pong, and error handlers
    client.on('pong', () => {
      this.hub.markAlive(client);
    });

    client.on('message', (data: RawData) => {
      this.handleClientMessage(client, data);
    });

    client.on('error', () => {
      this.hub.unregister(client);
    });

    await this.hub.registerAndReplay(client, userId, match, since);
  }

  handleDisconnect(client: WebSocket): void {
    this.hub.unregister(client);
  }

  private handleClientMessage(client: WebSocket, raw: RawData): void {
    let text: string;
    if (typeof raw === 'string') {
      text = raw;
    } else if (Buffer.isBuffer(raw)) {
      text = raw.toString('utf8');
    } else if (Array.isArray(raw)) {
      text = Buffer.concat(raw).toString('utf8');
    } else {
      text = Buffer.from(raw).toString('utf8');
    }

    try {
      const parsed = JSON.parse(text) as { type?: unknown };
      if (parsed && parsed.type === 'ping') {
        const pong: WsPongEvent = {
          type: 'pong',
          timestamp: new Date().toISOString(),
        };
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify(pong));
        }
      }
    } catch {
      // Ignore malformed client frames gracefully
    }
  }

  private parseRequestUrl(req: IncomingMessage): URL {
    const rawUrl = req.url ?? '/ws';
    return new URL(rawUrl, 'http://localhost');
  }

  private extractToken(req: IncomingMessage, url: URL): string | null {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string') {
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      if (match?.[1]) {
        return match[1].trim();
      }
    }
    const queryToken = url.searchParams.get('token');
    if (queryToken && queryToken.trim().length > 0) {
      return queryToken.trim();
    }
    return null;
  }

  private parseSince(rawSince: string | null): number | null {
    if (rawSince === null || rawSince === '') {
      return 0;
    }
    if (!/^\d+$/.test(rawSince)) {
      return null;
    }
    const parsed = Number.parseInt(rawSince, 10);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return null;
    }
    return parsed;
  }

  private rejectSocket(client: WebSocket, code: string, message: string): void {
    const errEvent: WsErrorEvent = {
      type: 'error',
      code,
      message,
    };
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(JSON.stringify(errEvent));
      } catch {
        // Ignore send errors on closing socket
      }
    }
    try {
      client.close(1008, message);
    } catch {
      // Ignore close errors
    }
  }
}
