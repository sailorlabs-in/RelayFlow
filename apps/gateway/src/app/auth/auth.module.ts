import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

import { EmailModule } from '../email/email.module';
import { UsersModule } from '../users/users.module';

import { AuthService } from './services/auth.service';

@Module({
  imports: [
    UsersModule,
    EmailModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>(
          'auth.jwtSecret',
          'relayflow-super-secret-key-12345',
        ),
        signOptions: {
          expiresIn: configService.get<string>(
            'auth.accessExpiration',
            '15m',
          ) as any,
        },
      }),
    }),
  ],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
