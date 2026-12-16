import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

import { CryptoModule } from '../crypto/crypto.module';
import { EmailModule } from '../email/email.module';
import { UsersModule } from '../users/users.module';

import { AuthCookieService } from './services/auth-cookie.service';
import { AuthSessionService } from './services/auth-session.service';
import { AuthService } from './services/auth.service';

@Module({
  imports: [
    UsersModule,
    EmailModule,
    CryptoModule,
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
  providers: [AuthService, AuthCookieService, AuthSessionService],
  exports: [AuthService, AuthCookieService, AuthSessionService, CryptoModule],
})
export class AuthModule {}
