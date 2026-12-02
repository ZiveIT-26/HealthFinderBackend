import {
  Controller, Delete,
  Get,
  Req, UseGuards,
} from '@nestjs/common';
import { DbService } from '../../services/db/db.service.js';
import type { Request } from 'express';
import type { AuthenticatedRequestUser } from '../../auth/auth.types.js';
import { AccessTokenAuthGuard } from '../../auth/access-token-auth.guard.js';

@Controller('user')
@UseGuards(AccessTokenAuthGuard)
export class UserController {
  constructor(private readonly dbService: DbService) {}

  @Get()
  getCurrentUser(@Req() request: Request & { user: AuthenticatedRequestUser }) {
    return this.dbService
      .getUser(request.user.id)
      .then(({ id, email, displayName, avatarUrl, createdAt }) => ({
        id,
        email,
        displayName,
        avatarUrl,
        createdAt,
      }));
  }

  @Delete()
  deleteUserAccount(
    @Req() request: Request & { user: AuthenticatedRequestUser },
  ) {
    return this.dbService.deleteUser(request.user.id);
  }
}
