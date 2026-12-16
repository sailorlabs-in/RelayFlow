import { ErrorCodes } from '@chat-app/shared-constants';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import { CryptoService } from '../../crypto/services/crypto.service';

@ApiTags('Crypto')
@Controller('crypto')
export class CryptoController {
  constructor(private readonly cryptoService: CryptoService) {}

  @Get('public-key')
  @ApiOperation({
    summary: 'RSA public key for encrypting passwords',
    description:
      'Returns the SPKI PEM public key. Clients encrypt the UTF-8 password with RSA-OAEP (SHA-256) and send the ciphertext base64-encoded.',
  })
  @ApiResponse({
    status: 200,
    schema: {
      type: 'object',
      properties: {
        publicKey: {
          type: 'string',
          example:
            '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqh...\n-----END PUBLIC KEY-----',
        },
        algorithm: { type: 'string', example: 'RSA-OAEP-256' },
      },
    },
  })
  getPublicKey(): { publicKey: string; algorithm: string } {
    return {
      publicKey: this.cryptoService.publicKey,
      algorithm: 'RSA-OAEP-256',
    };
  }

  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('encrypt')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Encrypt a password with the public key (non-production only)',
    description:
      'Swagger helper: returns the base64 ciphertext to paste into the `password` field of /auth/login or /auth/register. Responds 404 in production.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['password'],
      properties: { password: { type: 'string', example: 'superpassword123' } },
    },
  })
  encrypt(@Body('password') password: string): { encryptedPassword: string } {
    if (process.env.NODE_ENV === 'production' || typeof password !== 'string') {
      throw CustomExceptionFactory.create(ErrorCodes.NOT_FOUND);
    }
    return { encryptedPassword: this.cryptoService.encryptPassword(password) };
  }
}
