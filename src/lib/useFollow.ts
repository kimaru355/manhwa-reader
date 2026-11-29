import { Alert, Platform, ToastAndroid } from 'react-native';

import { useLibrary } from './library';
import type { Shelf } from './listCategories';
import type { Chapter, Series } from './types';
import { followedIn, isFollowed, UPDATES_NAME, updatesCategoryId } from './updates';
import { startTracking, stopTracking } from './updatesStore';

const toast = (msg: string) => {
  if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT);
};

/**
 * Following a title for new chapters: it goes into the "Updates" category of the favorites or the wishlist (the
 * category is made the first time). A title in neither list is first added to the one the reader picks.
 */
export function useFollow() {
  const lib = useLibrary();

  const followIn = (shelf: Shelf, series: Series, chapters: Chapter[]) => {
    const inShelf = shelf === 'favorites' ? lib.isFavorite(series.key) : lib.isWishlisted(series.key);
    if (!inShelf) (shelf === 'favorites' ? lib.toggleFavorite : lib.toggleWishlist)(series);
    const id = updatesCategoryId(lib.categories, shelf) ?? lib.addCategory(shelf, UPDATES_NAME);
    if (!id) {
      Alert.alert("Couldn't make the Updates category", 'This list already has as many categories as it can hold. Delete one and try again.');
      return;
    }
    lib.setInCategory(shelf, series.key, id, true);
    startTracking(
      series.key,
      chapters.map((c) => c.id),
      chapters[chapters.length - 1]?.name,
    );
    toast(`Following new chapters in ${shelf === 'favorites' ? 'Favorites' : 'Wishlist'} › ${UPDATES_NAME}`);
  };

  const follow = (series: Series, chapters: Chapter[]) => {
    if (lib.isFavorite(series.key)) return followIn('favorites', series, chapters);
    if (lib.isWishlisted(series.key)) return followIn('wishlist', series, chapters);
    Alert.alert('Follow new chapters', 'Updates are kept in a category of your favorites or your wishlist. Add this title to:', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Wishlist', onPress: () => followIn('wishlist', series, chapters) },
      { text: 'Favorites', onPress: () => followIn('favorites', series, chapters) },
    ]);
  };

  const unfollow = (series: Series) => {
    for (const shelf of followedIn(lib.categories, series.key)) {
      const id = updatesCategoryId(lib.categories, shelf);
      if (id) lib.setInCategory(shelf, series.key, id, false);
    }
    stopTracking(series.key);
    toast('No longer following new chapters');
  };

  return {
    isFollowed: (key: string) => isFollowed(lib.categories, key),
    follow,
    unfollow,
  };
}
