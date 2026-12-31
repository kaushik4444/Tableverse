'use strict';
/**
 * Inviting friends. Every account has one link (/?from=<username>). Somebody who makes a new account through it gets a welcome gift and
 * the person who shared it is thanked, both only once the new account has a confirmed address and has finished a few games with other
 * people. So opening empty accounts pays nothing, and a player is thanked for a limited number of friends.
 */
module.exports = {
  INVITE_GAMES: 3, // games with other people the new friend finishes before anything is paid
  INVITER_COINS: 100, // for the person who shared the link, per friend
  FRIEND_COINS: 50, // for the new friend, once
  MAX_PAID_FRIENDS: 10, // friends a player is thanked for, ever
  GIFT_AT: 3, // with this many friends the character below is theirs
  GIFT_ITEM: 'pet-maple', // lib/shop.js CHARS
  NEW_ACCOUNT_DAYS: 30, // an account older than this did not join through a link
};
