import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import {
  CreateTeamSchema,
  UpdateTeamSquadSchema,
  type CreateTeamInput,
  type UpdateTeamSquadInput,
} from '@krikbuzz/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TeamsService } from './teams.service';

@Controller('api/teams')
export class TeamsController {
  constructor(private readonly teamsService: TeamsService) {}

  @Get()
  listTeams() {
    return this.teamsService.listTeams();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  createTeam(
    @Body(new ZodValidationPipe(CreateTeamSchema)) body: CreateTeamInput,
  ) {
    return this.teamsService.createTeam(body);
  }

  @Put(':id/squad')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  updateTeamSquad(
    @Param('id') teamId: string,
    @Body(new ZodValidationPipe(UpdateTeamSquadSchema))
    body: UpdateTeamSquadInput,
  ) {
    return this.teamsService.updateTeamSquad(teamId, body);
  }
}
