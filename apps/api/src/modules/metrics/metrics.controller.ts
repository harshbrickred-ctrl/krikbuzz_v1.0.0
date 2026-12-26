import { Controller, Get, UseGuards } from '@nestjs/common';
import { CommentaryStatus, OutboxStatus, Role } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RealtimeMetricsService } from '../realtime/realtime-metrics.service';

@Controller('api/metrics')
export class MetricsController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimeMetrics: RealtimeMetricsService,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  async getMetrics() {
    const [ballGenerationTotal, commentaryQueueBacklog, outboxPendingCount] =
      await Promise.all([
        this.prisma.ball.count(),
        this.prisma.commentary.count({
          where: {
            status: { in: [CommentaryStatus.PENDING, CommentaryStatus.PROCESSING] },
          },
        }),
        this.prisma.outboxEvent.count({
          where: { status: OutboxStatus.PENDING },
        }),
      ]);

    const realtime = this.realtimeMetrics.getSnapshot();

    return {
      instanceId: process.env.INSTANCE_ID ?? 'api-1',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      realtime,
      pipeline: {
        ballGenerationTotal,
        commentaryQueueBacklog,
        outboxPendingCount,
      },
    };
  }
}
