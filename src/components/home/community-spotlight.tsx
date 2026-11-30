'use client';

import { useState, useEffect } from 'react';
import { useFirestore } from '@/firebase';
import { collection, query, where, limit, getDocs } from 'firebase/firestore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { MapPin, Loader2 } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Button } from '@/components/ui/button';


export function CommunitySpotlight() {
  const [founders, setFounders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const firestore = useFirestore();

  useEffect(() => {
    async function loadSpotlight() {
      if (!firestore) return;
      setIsLoading(true);
      try {
        const spotlightQuery = query(
          collection(firestore, 'professionalProfiles'),
          where('role', '==', 'founder'),
          where('status', '==', 'published'),
          where('visibility', '==', 'public'),
          where('schemaVersion', '==', 1),
          limit(6)
        );

        const snapshot = await getDocs(spotlightQuery);

        const profiles = snapshot.docs
          .map(doc => doc.data())
          .filter(data =>
            typeof data.uid === 'string' &&
            data.uid.length > 0
          )
          .map(data => ({ ...data, id: data.uid }));

        setFounders(profiles);
      } catch (error) {
        console.error('Error loading spotlight:', error);
        setFounders([]);
      } finally {
        setIsLoading(false);
      }
    }
    loadSpotlight();
  }, [firestore]);

  if (isLoading) {
    return (
      <div className="flex py-12 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (founders.length === 0) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        No published founder profiles available yet.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {founders.map((founder) => (
        <Card key={founder.id} className="overflow-hidden hover:shadow-xl transition-all group rounded-2xl">
          <div className="relative h-48 w-full bg-muted">
            <Image 
              src={founder.imageUrl || `https://picsum.photos/seed/${founder.id}/400/400`} 
              alt={founder.fullName || founder.name || 'Founder profile'}
              fill 
              className="object-cover group-hover:scale-105 transition-transform duration-500" 
            />
          </div>
          <CardHeader>
            <div className="flex justify-between items-start mb-2">
              <CardTitle className="text-xl line-clamp-1">{founder.fullName || founder.name}</CardTitle>
              <Badge variant="secondary">{founder.stage}</Badge>
            </div>
            <p className="text-sm font-medium line-clamp-2 text-muted-foreground h-10">
              {founder.headline}
            </p>
          </CardHeader>
          <CardContent>
            <div className="flex items-center text-xs text-muted-foreground mb-4">
              <MapPin className="mr-1 h-3 w-3" />
              {founder.location}
            </div>
            <Button variant="ghost" size="sm" className="w-full mt-4 text-primary" asChild>
              <Link href={`/founders/${founder.id}`}>View Profile</Link>
            </Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}