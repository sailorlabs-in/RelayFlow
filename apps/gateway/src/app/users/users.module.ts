import { Friendship, User } from '@chat-app/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UsersService } from './services/users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, Friendship])],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
