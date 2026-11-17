import type { Database } from 'better-sqlite3';

type Row = [title: string, genre: string, year: number, rating: number];

// Ids are assigned in this order, starting at 1.
const MOVIES: Row[] = [
  ['Harbor Lights', 'drama', 2011, 7.9],
  ['The Long Orbit', 'sci-fi', 2019, 8.4],
  ['Paper Kites', 'drama', 2004, 7.1],
  ['Night Shift Diner', 'comedy', 2016, 6.8],
  ['Iron Meridian', 'action', 2021, 7.3],
  ['Quiet Machines', 'sci-fi', 2014, 8.1],
  ['Second Summer', 'romance', 2009, 6.5],
  ['The Cartographer', 'drama', 2018, 8.6],
  ['Loose Change', 'comedy', 2012, 7.2],
  ['Glass Horizon', 'sci-fi', 2022, 7.7],
  ['Redline Protocol', 'action', 2017, 6.9],
  ['Small Hours', 'drama', 2020, 7.5],
  ['Marigold Street', 'romance', 2015, 7.0],
  ['Echo Station', 'sci-fi', 2008, 6.6],
  ['Bad Neighbours Club', 'comedy', 2019, 6.1],
  ['Cold Front', 'thriller', 2013, 7.8],
  ['The Understudy', 'drama', 2007, 6.9],
  ['Last Train to Vega', 'action', 2010, 7.6],
  ['Borrowed Time', 'thriller', 2021, 8.0],
  ['Sunday People', 'comedy', 2005, 7.4],
  ['Low Tide', 'thriller', 2016, 6.7],
  ['Starfall Kids', 'sci-fi', 2017, 7.0],
  ['An Ordinary Wedding', 'romance', 2022, 6.3],
  ['Stone and Salt', 'drama', 2015, 8.2],
  ['Fast Company', 'action', 2014, 6.2],
  ['The Night Clerk', 'thriller', 2009, 7.2],
  ['Two Left Feet', 'comedy', 2021, 6.6],
  ['Winter Letters', 'romance', 2018, 7.6],
  ['Deep Field', 'sci-fi', 2011, 7.4],
  ['Open Water Road', 'action', 2023, 7.1],
];

export function seedMovies(db: Database): void {
  const insert = db.prepare('INSERT INTO movies (title, genre, year, rating) VALUES (?, ?, ?, ?)');
  const insertAll = db.transaction((rows: Row[]) => {
    for (const row of rows) insert.run(...row);
  });
  insertAll(MOVIES);
}

export const SEEDED_MOVIE_COUNT = MOVIES.length;
