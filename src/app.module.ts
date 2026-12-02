import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import llmConfig from './config/llm.config.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ChatController } from './controllers/chat/chat.controller.js';
import { ChatSessionService } from './services/llm/chat-session.service.js';
import { DbService } from './services/db/db.service.js';
import { AgentService } from './services/llm/agent.service.js';
import { AuthController } from './controllers/auth/auth.controller.js';
import { AuthService } from './services/auth/auth.service.js';
import { AccessTokenAuthGuard } from './auth/access-token-auth.guard.js';
import { SessionTitleService } from './services/llm/session-title.service.js';
import { DeviceLocationService } from './services/llm/device-location.service.js';
import { SharedMemoryController } from './controllers/memory/shared-memory.controller.js';
import { UserController } from './controllers/user/user.controller.js';
import { DiseaseAlertService } from './services/alert/disease-alert.service.js';
import { AlertsController } from './controllers/alerts/alerts.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [llmConfig],
    }),
    ScheduleModule.forRoot(),
    HttpModule,
  ],
  controllers: [
    AppController,
    ChatController,
    AuthController,
    SharedMemoryController,
    UserController,
    AlertsController,
  ],
  providers: [
    AppService,
    ChatSessionService,
    DbService,
    AgentService,
    AuthService,
    AccessTokenAuthGuard,
    SessionTitleService,
    DeviceLocationService,
    DiseaseAlertService,
  ],
})
export class AppModule {}
