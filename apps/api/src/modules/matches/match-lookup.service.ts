import { Injectable, NotFoundException } from '@nestjs/common';
import type { Match } from '@prisma/client';
import { ERROR_CODES } from '@krikbuzz/api-contracts';
import { PrismaService } from '../../database/prisma.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class MatchLookupService {
  constructor(private readonly prisma: PrismaService) {}

  async findByIdOrSlug(idOrSlug: string): Promise<Match> {
    const trimmed = idOrSlug.trim();
    const match = UUID_REGEX.test(trimmed)
      ? await this.prisma.match.findFirst({
          where: { OR: [{ id: trimmed }, { slug: trimmed }] },
        })
      : await this.prisma.match.findUnique({
          where: { slug: trimmed },
        });

    if (!match) {
      throw new NotFoundException({
        code: ERROR_CODES.MATCH_NOT_FOUND,
        message: `Match '${trimmed}' not found`,
      });
    }

    return match;
  }
}
