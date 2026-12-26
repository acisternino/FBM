/**
 * Small valid Places backup fixture used by the Milestone 1 vertical slice
 * and browser tests. Milestone 2 replaces this with the full fixture suite.
 */
export const MINIMAL_PLACES_BACKUP = {
  guid: "root________",
  title: "",
  index: 0,
  dateAdded: 1797109567929000,
  lastModified: 1797892329317000,
  id: 1,
  typeCode: 2,
  type: "text/x-moz-place-container",
  root: "placesRoot",
  children: [
    {
      guid: "menu________",
      title: "menu",
      index: 0,
      dateAdded: 1503756599000000,
      lastModified: 1797892329317000,
      id: 2,
      typeCode: 2,
      type: "text/x-moz-place-container",
      root: "bookmarksMenuFolder",
      children: [
        {
          guid: "KqtHyRpn9LM4",
          title: "Mozilla Firefox",
          index: 0,
          dateAdded: 1796150301179000,
          lastModified: 1796152331550000,
          id: 114,
          typeCode: 2,
          type: "text/x-moz-place-container",
          children: [
            {
              guid: "h0AbCdEfGh12",
              title: "Firefox Help & Tips",
              uri: "https://support.mozilla.org/",
              index: 0,
              dateAdded: 1796150301179000,
              lastModified: 1796152331550000,
              id: 115,
              typeCode: 1,
              type: "text/x-moz-place",
            },
          ],
        },
        {
          guid: "sep_________",
          title: "",
          index: 1,
          dateAdded: 1796150301179000,
          lastModified: 1796152331550000,
          id: 116,
          typeCode: 3,
          type: "text/x-moz-place-separator",
        },
      ],
    },
    {
      guid: "toolbar_____",
      title: "toolbar",
      index: 1,
      dateAdded: 1503756599000000,
      lastModified: 1797892329317000,
      id: 3,
      typeCode: 2,
      type: "text/x-moz-place-container",
      root: "toolbarFolder",
    },
    {
      guid: "unfiled_____",
      title: "unfiled",
      index: 2,
      dateAdded: 1503756599000000,
      lastModified: 1797892329317000,
      id: 4,
      typeCode: 2,
      type: "text/x-moz-place-container",
      root: "unfiledBookmarksFolder",
      children: [
        {
          guid: "unfiledBmk12",
          title: "Unsorted bookmark",
          uri: "https://example.com/?a=1&b=2",
          index: 0,
          dateAdded: 1796150301179000,
          lastModified: 1796152331550000,
          id: 117,
          typeCode: 1,
          type: "text/x-moz-place",
        },
      ],
    },
    {
      guid: "mobile______",
      title: "mobile",
      index: 3,
      dateAdded: 1503756599000000,
      lastModified: 1797892329317000,
      id: 5,
      typeCode: 2,
      type: "text/x-moz-place-container",
      root: "mobileFolder",
    },
  ],
} as const;

export const MINIMAL_PLACES_BACKUP_JSON = JSON.stringify(MINIMAL_PLACES_BACKUP);

/** 1 root + 4 built-ins + 2 menu children + 1 nested bookmark + 1 unfiled bookmark. */
export const MINIMAL_PLACES_NODE_COUNT = 9;
